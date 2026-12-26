import { NextResponse } from 'next/server'
import { apiError, isApiError, requireUser } from '@/lib/api-auth'

const categories = ['Lead', 'Guest', 'Customer'] as const
const phonePattern = /^\+[1-9]\d{7,14}$/
const contactColumns = 'id,name,phone_e164,email,city,category,status,source,opted_in,consent_source,consent_at,created_at'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function normalizeContact(value: unknown, userId: string) {
  if (!isRecord(value)) return null
  const name = typeof value.name === 'string' ? value.name.trim() : ''
  const phone = typeof value.phone === 'string' ? value.phone.replace(/[\s()-]/g, '') : ''
  const category = categories.find((item) => item === value.category) ?? 'Lead'
  if (!name || name.length > 160 || !phonePattern.test(phone)) return null

  const email = typeof value.email === 'string' && value.email.trim() ? value.email.trim() : null
  const city = typeof value.city === 'string' && value.city.trim() ? value.city.trim().slice(0, 120) : null
  const source = typeof value.source === 'string' && value.source.trim() ? value.source.trim().slice(0, 120) : 'Manual'

  return {
    user_id: userId,
    name,
    phone_e164: phone,
    email,
    city,
    category,
    status: category === 'Lead' ? 'New' : category === 'Guest' ? 'New guest' : 'Converted',
    source,
    opted_in: false,
  }
}

export async function GET() {
  const auth = await requireUser()
  if (isApiError(auth)) return auth.error

  const { data, error } = await auth.supabase
    .from('contacts')
    .select(contactColumns)
    .order('created_at', { ascending: false })
    .limit(1000)

  if (error) return apiError('Unable to load contacts.', 500)
  return NextResponse.json({
    contacts: data.map((contact) => ({ ...contact, phone: contact.phone_e164 })),
  })
}

export async function POST(request: Request) {
  const auth = await requireUser()
  if (isApiError(auth)) return auth.error

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return apiError('Request body must be valid JSON.')
  }
  if (!isRecord(body)) return apiError('A contact or contacts list is required.')

  const inputs = Array.isArray(body.contacts) ? body.contacts : [body.contact]
  if (!inputs.length || inputs.length > 500) return apiError('Import between 1 and 500 contacts at a time.')

  const rows = inputs.map((contact) => normalizeContact(contact, auth.user.id))
  if (rows.some((row) => row === null)) {
    return apiError('Each contact needs a name and a valid international phone number.')
  }
  const validRows = rows.filter((row): row is NonNullable<typeof row> => row !== null)

  if (body.groupNames !== undefined) {
    if (!Array.isArray(body.groupNames) || body.groupNames.length < 1 || body.groupNames.length > 10) {
      return apiError('Choose between 1 and 10 groups for this import.')
    }

    const groupNames = body.groupNames.map((value) => typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '')
    if (groupNames.some((name) => !name || name.length > 80)) {
      return apiError('Group names must contain 1–80 characters.')
    }
    const uniqueGroupNames = [...new Map(groupNames.map((name) => [name.toLocaleLowerCase(), name])).values()]
    const phones = validRows.map((row) => row.phone_e164)
    if (new Set(phones).size !== phones.length) {
      return apiError('Remove duplicate phone numbers from the import file before retrying.')
    }

    const { data: existingContacts, error: existingContactsError } = await auth.supabase
      .from('contacts')
      .select('id,phone_e164')
      .in('phone_e164', phones)
    if (existingContactsError) return apiError('Unable to check existing contacts for this import.', 500)

    const existingByPhone = new Map((existingContacts ?? []).map((contact) => [contact.phone_e164, contact.id]))
    const { data: existingGroups, error: existingGroupsError } = await auth.supabase
      .from('contact_groups')
      .select('id,name')
      .order('name')
    if (existingGroupsError) return apiError('Unable to load contact groups. Run the latest Supabase schema.', 500)

    const existingGroupByName = new Map((existingGroups ?? []).map((group) => [group.name.toLocaleLowerCase(), group]))
    const canonicalGroupNames = uniqueGroupNames.map((name) => existingGroupByName.get(name.toLocaleLowerCase())?.name ?? name)
    const { error: groupInsertError } = await auth.supabase
      .from('contact_groups')
      .upsert(canonicalGroupNames.map((name) => ({ user_id: auth.user.id, name })), {
        onConflict: 'user_id,name',
        ignoreDuplicates: true,
      })
    if (groupInsertError) return apiError('Unable to create or reuse the selected contact groups.', 500)

    const { data: groups, error: groupsError } = await auth.supabase
      .from('contact_groups')
      .select('id,name')
      .in('name', canonicalGroupNames)
    if (groupsError) return apiError('Unable to load the selected contact groups.', 500)
    if (groups.length !== canonicalGroupNames.length) {
      return apiError('One or more selected contact groups could not be found.', 500)
    }

    const newRows = validRows.filter((row) => !existingByPhone.has(row.phone_e164))
    let createdContacts: Array<{ id: string; phone_e164: string }> = []
    if (newRows.length) {
      const { data, error } = await auth.supabase
        .from('contacts')
        .insert(newRows)
        .select('id,phone_e164')
      if (error?.code === '23505') return apiError('A phone number was added concurrently. Retry the import to assign its groups.', 409)
      if (error) return apiError('Unable to save imported contacts.', 500)
      createdContacts = data
    }

    const contactIds = [...existingByPhone.values(), ...createdContacts.map((contact) => contact.id)]
    const memberships = groups.flatMap((group) => contactIds.map((contactId) => ({
      user_id: auth.user.id,
      group_id: group.id,
      contact_id: contactId,
    })))
    const { error: membershipError } = await auth.supabase
      .from('contact_group_memberships')
      .upsert(memberships, { onConflict: 'group_id,contact_id', ignoreDuplicates: true })
    if (membershipError) {
      return apiError('Contacts were saved, but group assignment failed. Retry the import to finish assigning groups.', 500)
    }

    const { data: importedContacts, error: importedContactsError } = await auth.supabase
      .from('contacts')
      .select(contactColumns)
      .in('id', contactIds)
    if (importedContactsError) return apiError('Contacts were grouped but could not be refreshed.', 500)

    return NextResponse.json({
      contacts: importedContacts.map((contact) => ({ ...contact, phone: contact.phone_e164 })),
      groups: groups.map((group) => ({ id: group.id, name: group.name, contactIds })),
    }, { status: 201 })
  }

  const { data, error } = await auth.supabase
    .from('contacts')
    .insert(validRows)
    .select(contactColumns)

  if (error?.code === '23505') return apiError('One or more phone numbers already exist in your contacts.', 409)
  if (error) return apiError('Unable to save contacts.', 500)

  return NextResponse.json({
    contacts: data.map((contact) => ({ ...contact, phone: contact.phone_e164 })),
  }, { status: 201 })
}
