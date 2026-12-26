'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { readSheet } from 'read-excel-file/browser'
import { logoutDemoAction } from '@/app/actions/auth'
import {
  Activity, Archive, ArrowDownRight, ArrowRight, ArrowUpRight, BarChart3, Bell, Bold,
  BriefcaseBusiness, CalendarDays, Check, CheckCheck, ChevronDown, ChevronLeft, ChevronRight,
  CircleHelp, Clock3, CloudUpload, ContactRound, Download, FileText, Filter, Image, Inbox,
  LayoutDashboard, LifeBuoy, ListFilter, LogOut, Megaphone, Menu, MessageCircle, MoreHorizontal,
  Paperclip, Phone, Plus, Search, Send, Settings, ShieldCheck, Smile, Sparkles, Tag, Trash2, Users,
  UserRound, UserRoundPlus, Video, X,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

type Contact = { id?: string; name: string; phone: string; city: string; category: 'Lead' | 'Guest' | 'Customer'; status: string; source: string; optedIn: boolean; initials: string; color: string; email?: string; consentSource?: string | null; consentAt?: string | null; groupNames?: string[]; handoffRequestedAt?: string | null }
type ContactGroup = { id: string; name: string; contactIds: string[] }
type Message = { id?: string; text: string; time: string; createdAt?: string; from: 'them' | 'me'; status?: string }
type ConversationRecord = {
  handoff_requested_at?: string | null
  contact?: Record<string, unknown> | null
  messages?: Array<{ id: string; body: string; direction: string; status: string; created_at: string }>
}
type CampaignRecord = { id: string; name: string; status: string; template_name: string | null; template_language: string; template_parameters?: string[]; audience_category: Contact['category'] | null; audience_group_id: string | null; scheduled_at: string | null; total_recipients: number; sent_count: number; failed_count: number; created_at: string }
type TemplateRecord = { name: string; category: string; status: string; language: string; components: unknown[] }
type MediaRecord = { id: string; name: string; mime_type: string; size_bytes: number; url: string | null }
type AutomationRecord = { id: string; name: string; trigger_type: string; configuration: Record<string, unknown>; is_active: boolean; created_at?: string; updated_at?: string }
type BotFlowNodeType = 'text_message' | 'button_message' | 'call_to_action' | 'whatsapp_template' | 'list_message' | 'media_message' | 'location' | 'contact_card' | 'wait' | 'assign' | 'end'
type BotFlowNode = { id: string; type: BotFlowNodeType; text: string; options: string[] }
type BotFlowComponent = { type: BotFlowNodeType; title: string; category: 'MESSAGES' | 'INTERACTIVE' | 'LOGIC'; description: string; icon: LucideIcon; initialText: string; options?: string[] }
type AnalyticsRecord = { contacts: number; leads: number; guests: number; optedIn: number; sent: number; delivered: number; read: number; failed: number; dailySent: number[] }
type SettingsRecord = { workspace_name: string; workspace_slug: string; business_description: string; timezone: string }

const botFlowComponents: BotFlowComponent[] = [
  { type: 'text_message', title: 'Text message', category: 'MESSAGES', description: 'Send a WhatsApp text reply.', icon: MessageCircle, initialText: 'Hi {{first_name}}, how can we help?' },
  { type: 'button_message', title: 'Button message', category: 'MESSAGES', description: 'Ask a question with quick replies.', icon: CheckCheck, initialText: 'Choose an option:', options: ['Product info', 'Talk to our team'] },
  { type: 'call_to_action', title: 'Call to action', category: 'MESSAGES', description: 'Invite a customer to take an action.', icon: ArrowRight, initialText: 'Explore our latest collection.' },
  { type: 'whatsapp_template', title: 'WhatsApp template', category: 'MESSAGES', description: 'Send an approved template message.', icon: FileText, initialText: 'Select an approved template when connected.' },
  { type: 'list_message', title: 'List message', category: 'INTERACTIVE', description: 'Offer a menu of reply choices.', icon: ListFilter, initialText: 'Choose from the list below:', options: ['Option 1', 'Option 2', 'Option 3'] },
  { type: 'media_message', title: 'Media message', category: 'INTERACTIVE', description: 'Add an image, video, or document.', icon: Image, initialText: 'Add a media asset from your library.' },
  { type: 'location', title: 'Location', category: 'INTERACTIVE', description: 'Share a business location.', icon: ContactRound, initialText: 'Choose a saved business location.' },
  { type: 'contact_card', title: 'Contact card', category: 'INTERACTIVE', description: 'Share a phone contact.', icon: UserRound, initialText: 'Choose a contact to share.' },
  { type: 'wait', title: 'Wait', category: 'LOGIC', description: 'Pause before the next flow step.', icon: Clock3, initialText: 'Wait 1 hour' },
  { type: 'assign', title: 'Hand off to a person', category: 'LOGIC', description: 'Pause the bot and mark the conversation for human follow-up.', icon: Users, initialText: 'Pause automation and request a human reply.' },
  { type: 'end', title: 'End flow', category: 'LOGIC', description: 'Finish this conversation path.', icon: X, initialText: 'End this flow.' },
]

function createBotFlowNode(type: BotFlowNodeType): BotFlowNode {
  const component = botFlowComponents.find((item) => item.type === type)
  if (!component) throw new Error('Unknown bot flow component.')
  return { id: crypto.randomUUID(), type, text: component.initialText, options: component.options ?? [] }
}

function parseBotFlowNodes(configuration: Record<string, unknown>): BotFlowNode[] {
  const rawNodes = configuration.nodes
  if (Array.isArray(rawNodes)) {
    return rawNodes.flatMap((raw): BotFlowNode[] => {
      if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return []
      const value = raw as Record<string, unknown>
      const component = botFlowComponents.find((item) => item.type === value.type)
      if (!component) return []
      return [{
        id: typeof value.id === 'string' ? value.id : crypto.randomUUID(),
        type: component.type,
        text: typeof value.text === 'string' ? value.text : component.initialText,
        options: Array.isArray(value.options) ? value.options.filter((option): option is string => typeof option === 'string') : component.options ?? [],
      }]
    })
  }

  const legacyNodes: BotFlowNode[] = []
  if (typeof configuration.message === 'string') {
    const node = createBotFlowNode('text_message')
    legacyNodes.push({ ...node, text: configuration.message })
  }
  if (typeof configuration.question === 'string') {
    const node = createBotFlowNode('button_message')
    legacyNodes.push({ ...node, text: configuration.question })
  }
  if (Array.isArray(configuration.steps)) {
    for (const step of configuration.steps) {
      if (typeof step !== 'string') continue
      const normalized = step.toLowerCase()
      if ((typeof configuration.message === 'string' && /welcome|message/.test(normalized))
        || (typeof configuration.question === 'string' && /ask|question/.test(normalized))) continue
      const type: BotFlowNodeType = /wait|delay/.test(normalized)
        ? 'wait'
        : /route|assign|handoff|agent/.test(normalized)
          ? 'assign'
          : /end|finish/.test(normalized)
            ? 'end'
            : /question|reply|button/.test(normalized)
              ? 'button_message'
              : 'text_message'
      const node = createBotFlowNode(type)
      legacyNodes.push({ ...node, text: step })
    }
  }
  return legacyNodes
}

async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, { ...init, cache: 'no-store' })
  const payload = await response.json().catch(() => ({})) as { error?: unknown } & T
  if (!response.ok) {
    throw new Error(typeof payload.error === 'string' ? payload.error : `Request failed (${response.status}).`)
  }
  return payload
}

function mapApiContact(contact: Record<string, unknown>, index: number): Contact {
  const name = typeof contact.name === 'string' ? contact.name : 'Unknown contact'
  const initials = name.split(/\s+/).map((part) => part[0]).slice(0, 2).join('').toUpperCase()
  const colors = ['avatar-lilac', 'avatar-peach', 'avatar-blue', 'avatar-green', 'avatar-yellow', 'avatar-rose']
  return {
    id: typeof contact.id === 'string' ? contact.id : undefined,
    name,
    phone: typeof contact.phone === 'string' ? contact.phone : typeof contact.phone_e164 === 'string' ? contact.phone_e164 : '',
    city: typeof contact.city === 'string' ? contact.city : 'Not set',
    category: contact.category === 'Guest' || contact.category === 'Customer' ? contact.category : 'Lead',
    status: typeof contact.status === 'string' ? contact.status : 'New',
    source: typeof contact.source === 'string' ? contact.source : 'Manual',
    optedIn: contact.opted_in === true || contact.optedIn === true,
    consentSource: typeof contact.consent_source === 'string' ? contact.consent_source : null,
    consentAt: typeof contact.consent_at === 'string' ? contact.consent_at : null,
    initials,
    color: colors[index % colors.length],
    email: typeof contact.email === 'string' ? contact.email : undefined,
  }
}

function contactGroupNames(contact: Contact, groups: ContactGroup[]) {
  const names = new Set(contact.groupNames ?? [])
  if (contact.id) {
    for (const group of groups) {
      if (group.contactIds.includes(contact.id)) names.add(group.name)
    }
  }
  return [...names]
}

const initialContacts: Contact[] = [
  { name: 'Aarav Mehta', phone: '+91 98765 43210', city: 'Mumbai', category: 'Lead', status: 'Interested', source: 'Website', optedIn: true, initials: 'AM', color: 'avatar-lilac', email: 'aarav.m@example.com' },
  { name: 'Priya Sharma', phone: '+91 98765 43211', city: 'Pune', category: 'Lead', status: 'Follow-up', source: 'Instagram', optedIn: true, initials: 'PS', color: 'avatar-peach', email: 'priya.s@example.com' },
  { name: 'Kabir Rao', phone: '+91 98765 43212', city: 'Bengaluru', category: 'Customer', status: 'Converted', source: 'Referral', optedIn: true, initials: 'KR', color: 'avatar-blue', email: 'kabir.r@example.com' },
  { name: 'Ananya Iyer', phone: '+91 98765 43213', city: 'Hyderabad', category: 'Guest', status: 'New guest', source: 'WhatsApp', optedIn: true, initials: 'AI', color: 'avatar-green', email: 'ananya.i@example.com' },
  { name: 'Rohan Kapoor', phone: '+91 98765 43214', city: 'Delhi', category: 'Lead', status: 'Qualified', source: 'Facebook', optedIn: false, initials: 'RK', color: 'avatar-yellow', email: 'rohan.k@example.com' },
  { name: 'Zara Khan', phone: '+91 98765 43215', city: 'Mumbai', category: 'Guest', status: 'Contacted', source: 'Walk-in', optedIn: true, initials: 'ZK', color: 'avatar-rose', email: 'zara.k@example.com' },
]

const initialMessages: Record<string, Message[]> = {
  'Aarav Mehta': [{ text: 'Hi, I saw your new collection online. Could you share more details?', time: '10:24 AM', from: 'them' }, { text: 'Hello Aarav! Happy to help. What would you like to know?', time: '10:26 AM', from: 'me' }, { text: 'Do you have the blue color in stock?', time: '10:29 AM', from: 'them' }],
  'Priya Sharma': [{ text: 'Thanks for reaching out! I would love to know more about the offer.', time: '9:42 AM', from: 'them' }, { text: 'Of course, Priya. I can send over the details right away.', time: '9:48 AM', from: 'me' }],
  'Kabir Rao': [{ text: 'The order arrived safely, thank you!', time: 'Yesterday', from: 'them' }, { text: 'So glad to hear that, Kabir. Enjoy!', time: 'Yesterday', from: 'me' }],
  'Ananya Iyer': [{ text: 'Can I book a time for this weekend?', time: 'Yesterday', from: 'them' }],
}

const navGroups: { title: string; items: { label: string; icon: LucideIcon }[] }[] = [
  { title: 'WORKSPACE', items: [{ label: 'Overview', icon: LayoutDashboard }, { label: 'WhatsApp Chats', icon: MessageCircle }, { label: 'Contacts', icon: ContactRound }, { label: 'Groups', icon: Tag }, { label: 'Leads', icon: UserRoundPlus }, { label: 'Guests', icon: ContactRound }, { label: 'Customers', icon: BriefcaseBusiness }] },
  { title: 'ENGAGE', items: [{ label: 'Campaigns', icon: Megaphone }, { label: 'Create campaign', icon: Plus }, { label: 'Scheduled', icon: CalendarDays }, { label: 'Templates', icon: FileText }, { label: 'Media Library', icon: Image }, { label: 'Automation', icon: Sparkles }] },
  { title: 'MANAGE', items: [{ label: 'Analytics', icon: BarChart3 }, { label: 'Team', icon: Users }, { label: 'Integration', icon: ShieldCheck }, { label: 'Settings', icon: Settings }] },
]

const pageCopy: Record<string, { eyebrow: string; title: string; description: string }> = {
  Overview: { eyebrow: 'MONDAY, DECEMBER 16', title: 'Good morning, Spido', description: 'Here’s what’s happening across your workspace today.' },
  Contacts: { eyebrow: 'YOUR AUDIENCE', title: 'Contacts', description: 'Manage every lead, guest, and customer in one place.' },
  Groups: { eyebrow: 'CONTACT GROUPS', title: 'Groups', description: 'Find every group, see its members, and choose audiences for campaigns.' },
  Leads: { eyebrow: 'YOUR AUDIENCE', title: 'Leads', description: 'Track prospects, follow-ups, and qualification.' },
  Guests: { eyebrow: 'YOUR AUDIENCE', title: 'Guests', description: 'Manage guest contacts and follow-up opportunities.' },
  Customers: { eyebrow: 'YOUR AUDIENCE', title: 'Customers', description: 'Keep customer profiles and conversations together.' },
  'WhatsApp Chats': { eyebrow: 'INBOX', title: 'WhatsApp Chats', description: 'A shared inbox for every customer conversation.' },
  Campaigns: { eyebrow: 'CAMPAIGN CENTER', title: 'Campaigns', description: 'Create thoughtful campaigns for opted-in contacts.' },
  Scheduled: { eyebrow: 'UP NEXT', title: 'Scheduled campaigns', description: 'Review what’s queued for your audience.' },
  Templates: { eyebrow: 'MESSAGE LIBRARY', title: 'Templates', description: 'Manage reusable message drafts and approval states.' },
  'Media Library': { eyebrow: 'ASSETS', title: 'Media library', description: 'Keep campaign-ready files organized in one place.' },
  Automation: { eyebrow: 'WORKFLOWS', title: 'Automation', description: 'Explore simple ways to keep conversations moving.' },
  Analytics: { eyebrow: 'REPORTING', title: 'Analytics', description: 'Understand campaign delivery and audience engagement.' },
  Team: { eyebrow: 'YOUR PEOPLE', title: 'Team management', description: 'Coordinate assignments across your workspace.' },
  Integration: { eyebrow: 'CHANNELS', title: 'WhatsApp integration', description: 'Connect your official WhatsApp Business account.' },
  Settings: { eyebrow: 'PREFERENCES', title: 'Workspace settings', description: 'Manage your brand, profile, and workspace preferences.' },
}

function parseCSV(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let value = ''
  let quoted = false
  for (let index = 0; index < text.length; index++) {
    const char = text[index]
    if (char === '"') {
      if (quoted && text[index + 1] === '"') { value += '"'; index++ }
      else quoted = !quoted
    } else if (char === ',' && !quoted) {
      row.push(value); value = ''
    } else if ((char === '\n' || char === '\r') && !quoted) {
      if (char === '\r' && text[index + 1] === '\n') index++
      row.push(value); value = ''
      if (row.some((cell) => cell.trim())) rows.push(row)
      row = []
    } else value += char
  }
  row.push(value)
  if (row.some((cell) => cell.trim())) rows.push(row)
  return rows
}

function Avatar({ contact, small = false }: { contact: Contact; small?: boolean }) {
  return <span className={`avatar ${contact.color} ${small ? 'avatar-small' : ''}`} aria-hidden="true">{contact.initials}</span>
}

function Button({ children, onClick, kind = 'secondary', className = '', disabled = false, type = 'button' }: { children: React.ReactNode; onClick?: () => void; kind?: 'primary' | 'secondary' | 'quiet'; className?: string; disabled?: boolean; type?: 'button' | 'submit' }) {
  return <button type={type} className={`action-button action-${kind} ${className}`} onClick={onClick} disabled={disabled}>{children}</button>
}

function StatCard({ label, value, delta, icon: Icon, accent = '' }: { label: string; value: string; delta: string; icon: LucideIcon; accent?: string }) {
  return <article className="stat-card"><div className="stat-top"><span>{label}</span><span className={`stat-icon ${accent}`}><Icon size={17} /></span></div><div className="stat-value">{value}</div><div className="stat-foot"><span className="delta"><ArrowUpRight size={13} /> {delta}</span><span>vs. last 30 days</span></div></article>
}

export default function SunshineWorkspace({ mode = 'demo' }: { mode?: 'demo' | 'supabase' }) {
  const [page, setPage] = useState('Overview')
  const [contacts, setContacts] = useState<Contact[]>(mode === 'demo' ? initialContacts : [])
  const [activeChat, setActiveChat] = useState('Aarav Mehta')
  const [messages, setMessages] = useState<Record<string, Message[]>>(mode === 'demo' ? initialMessages : {})
  const [unreadInboundCount, setUnreadInboundCount] = useState(0)
  const observedInboundMessageIds = useRef<Set<string> | null>(null)
  const [draft, setDraft] = useState('')
  const [search, setSearch] = useState('')
  const [contactModal, setContactModal] = useState(false)
  const [importModal, setImportModal] = useState(false)
  const [importRows, setImportRows] = useState<Contact[]>([])
  const [importError, setImportError] = useState('')
  const [importGroupInput, setImportGroupInput] = useState('')
  const [importGroupNames, setImportGroupNames] = useState<string[]>([])
  const [importProgress, setImportProgress] = useState(0)
  const [importing, setImporting] = useState(false)
  const [campaignModal, setCampaignModal] = useState(false)
  const [returnToCampaignAudience, setReturnToCampaignAudience] = useState(false)
  const [contactName, setContactName] = useState('')
  const [contactPhone, setContactPhone] = useState('')
  const [newCategory, setNewCategory] = useState<Contact['category']>('Lead')
  const [filter, setFilter] = useState('All')
  const [notice, setNotice] = useState('')
  const [chatFilter, setChatFilter] = useState('All chats')
  const [campaignStep, setCampaignStep] = useState(1)
  const [backendError, setBackendError] = useState('')
  const [consentContact, setConsentContact] = useState<Contact | null>(null)
  const [consentSource, setConsentSource] = useState('')
  const [templateModal, setTemplateModal] = useState(false)
  const [templateStep, setTemplateStep] = useState<'type' | 'details'>('type')
  const [templateKind, setTemplateKind] = useState<'HEADER' | 'CAROUSEL'>('HEADER')
  const [templateDraftName, setTemplateDraftName] = useState('')
  const [templateDraftCategory, setTemplateDraftCategory] = useState('UTILITY')
  const [templateDraftLanguage, setTemplateDraftLanguage] = useState('en_US')
  const [templateDraftHeaderFormat, setTemplateDraftHeaderFormat] = useState<'NONE' | 'TEXT' | 'IMAGE' | 'VIDEO'>('TEXT')
  const [templateDraftHeader, setTemplateDraftHeader] = useState('')
  const [templateDraftMedia, setTemplateDraftMedia] = useState<File | null>(null)
  const [templateMediaPreview, setTemplateMediaPreview] = useState<string | null>(null)
  const [templateDraftBody, setTemplateDraftBody] = useState('')
  const [templateSubmitting, setTemplateSubmitting] = useState(false)
  const [campaigns, setCampaigns] = useState<CampaignRecord[]>([])
  const [contactGroups, setContactGroups] = useState<ContactGroup[]>([])
  const [templates, setTemplates] = useState<TemplateRecord[]>([])
  const [mediaAssets, setMediaAssets] = useState<MediaRecord[]>([])
  const [automations, setAutomations] = useState<AutomationRecord[]>([])
  const [analytics, setAnalytics] = useState<AnalyticsRecord | null>(null)
  const [settings, setSettings] = useState<SettingsRecord>({ workspace_name: 'Spido Workspace', workspace_slug: 'spido-workspace', business_description: '', timezone: 'UTC' })
  const [campaignName, setCampaignName] = useState('')
  const [campaignTemplate, setCampaignTemplate] = useState('')
  const [campaignParameters, setCampaignParameters] = useState('')
  const [campaignCategory, setCampaignCategory] = useState<Contact['category'] | ''>('')
  const [campaignGroupId, setCampaignGroupId] = useState('')
  const [campaignSchedule, setCampaignSchedule] = useState('')
  const [whatsappStatus, setWhatsappStatus] = useState<{ connected: boolean; configured: boolean; displayPhoneNumber?: string; verifiedName?: string; webhookUrl?: string; webhookReady?: boolean; error?: string } | null>(null)
  const [selectedContactIds, setSelectedContactIds] = useState<string[]>([])
  useEffect(() => {
    if (!templateDraftMedia) {
      setTemplateMediaPreview(null)
      return
    }
    const previewUrl = URL.createObjectURL(templateDraftMedia)
    setTemplateMediaPreview(previewUrl)
    return () => URL.revokeObjectURL(previewUrl)
  }, [templateDraftMedia])

  useEffect(() => {
    if (mode !== 'supabase') return
    let active = true
    const load = async <T,>(path: string, onData: (data: T) => void) => {
      try {
        const data = await apiRequest<T>(path)
        if (active) onData(data)
      } catch (error) {
        if (active) setBackendError((current) => current ? `${current} ${error instanceof Error ? error.message : 'A workspace request failed.'}` : error instanceof Error ? error.message : 'A workspace request failed.')
      }
    }

    void load<{ contacts: Record<string, unknown>[] }>('/api/contacts', (data) => {
      const loadedContacts = data.contacts.map(mapApiContact)
      setContacts((existing) => {
        const existingById = new Map(existing.filter((contact) => contact.id).map((contact) => [contact.id!, contact]))
        return [
          ...loadedContacts.map((contact) => ({ ...existingById.get(contact.id!), ...contact })),
          ...existing.filter((contact) => !contact.id),
        ]
      })
    })
    void load<{ groups: ContactGroup[] }>('/api/contact-groups', (data) => setContactGroups(data.groups))
    const loadConversations = async () => {
      try {
        const data = await apiRequest<{ conversations: ConversationRecord[] }>('/api/conversations')
        if (!active) return
        const byContact: Record<string, Message[]> = {}
        const handoffs: Record<string, string | null> = {}
        const conversationContacts: Contact[] = []
        const previouslyObserved = observedInboundMessageIds.current
        const observed = previouslyObserved ?? new Set<string>()
        const newInboundMessages: Array<{ contactName: string; body: string }> = []
        for (const [index, conversation] of data.conversations.entries()) {
          const contactId = typeof conversation.contact?.id === 'string' ? conversation.contact.id : undefined
          const contactName = typeof conversation.contact?.name === 'string' ? conversation.contact.name : undefined
          const key = contactId ?? contactName
          if (!key) continue
          handoffs[key] = conversation.handoff_requested_at ?? null
          if (contactId) conversationContacts.push(mapApiContact(conversation.contact!, index))
          byContact[key] = (conversation.messages ?? []).map((message) => ({
            id: message.id,
            text: message.body,
            time: new Date(message.created_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }),
            createdAt: message.created_at,
            from: message.direction === 'inbound' ? 'them' : 'me',
            status: message.status,
          }))
          for (const message of conversation.messages ?? []) {
            if (message.direction !== 'inbound' || !message.id) continue
            if (previouslyObserved && !observed.has(message.id)) {
              newInboundMessages.push({ contactName: contactName ?? 'a customer', body: message.body })
            }
            observed.add(message.id)
          }
        }
        observedInboundMessageIds.current = observed
        setMessages(byContact)
        setContacts((existing) => {
          const merged = new Map(existing.filter((contact) => contact.id).map((contact) => [contact.id!, contact]))
          for (const contact of conversationContacts) {
            const key = contact.id!
            merged.set(key, {
              ...merged.get(key),
              ...contact,
              handoffRequestedAt: handoffs[key] ?? null,
            })
          }
          return [...merged.values(), ...existing.filter((contact) => !contact.id)]
        })
        const firstConversation = Object.keys(byContact)[0]
        if (firstConversation && previouslyObserved === null) setActiveChat(firstConversation)
        if (newInboundMessages.length) {
          setUnreadInboundCount((count) => count + newInboundMessages.length)
          const newest = newInboundMessages.at(-1)!
          toast(`New WhatsApp message from ${newest.contactName}: ${newest.body.slice(0, 80)}`)
        }
      } catch (error) {
        if (active) setBackendError((current) => current || (error instanceof Error ? error.message : 'Unable to refresh WhatsApp conversations.'))
      }
    }
    void loadConversations()
    const conversationPoll = window.setInterval(() => {
      if (document.visibilityState === 'visible') void loadConversations()
    }, 10_000)
    void load<{ campaigns: CampaignRecord[] }>('/api/campaigns', (data) => setCampaigns(data.campaigns))
    void load<{ assets: MediaRecord[] }>('/api/media', (data) => setMediaAssets(data.assets))
    void load<{ automations: AutomationRecord[] }>('/api/automations', (data) => setAutomations(data.automations))
    void load<{ analytics: AnalyticsRecord }>('/api/analytics', (data) => setAnalytics(data.analytics))
    void load<{ settings: SettingsRecord }>('/api/settings', (data) => setSettings(data.settings))
    void load<{ templates: TemplateRecord[] }>('/api/whatsapp/templates', (data) => setTemplates(data.templates))
    void load<{ connected: boolean; configured: boolean; displayPhoneNumber?: string; verifiedName?: string; webhookUrl?: string; webhookReady?: boolean; error?: string }>('/api/whatsapp/status', setWhatsappStatus)
    return () => { active = false; window.clearInterval(conversationPoll) }
  }, [mode])

  useEffect(() => {
    if (!campaignModal) setCampaignSchedule('')
  }, [campaignModal])

  const current = contacts.find((contact) => (contact.id ?? contact.name) === activeChat) ?? contacts[0] ?? {
    name: 'Select a conversation',
    phone: '',
    city: 'Not set',
    category: 'Lead' as const,
    status: 'New',
    source: 'WhatsApp',
    optedIn: false,
    initials: 'SP',
    color: 'avatar-lilac',
  }
  const visibleContacts = useMemo(() => contacts.filter((contact) => (filter === 'All' || contact.category === filter) && `${contact.name} ${contact.phone} ${contact.city} ${contactGroupNames(contact, contactGroups).join(' ')}`.toLowerCase().includes(search.toLowerCase())), [contacts, contactGroups, filter, search])
  const totalLeads = contacts.filter((contact) => contact.category === 'Lead').length
  const totalGuests = contacts.filter((contact) => contact.category === 'Guest').length

  function toast(message: string) { setNotice(message); window.setTimeout(() => setNotice(''), 3000) }
  function resetImport() {
    setImportRows([])
    setImportError('')
    setImportGroupInput('')
    setImportGroupNames([])
    setImportProgress(0)
    setImporting(false)
    setImportModal(false)
    setReturnToCampaignAudience(false)
  }
  function openAudienceGroupImport() {
    resetImport()
    setReturnToCampaignAudience(true)
    setCampaignModal(false)
    setImportModal(true)
  }
  function addImportGroup() {
    const name = importGroupInput.trim().replace(/\s+/g, ' ')
    if (!name || name.length > 80) {
      toast('Group names must contain 1–80 characters')
      return
    }
    if (importGroupNames.some((groupName) => groupName.toLocaleLowerCase() === name.toLocaleLowerCase())) {
      setImportGroupInput('')
      return
    }
    if (importGroupNames.length >= 10) {
      toast('An import can be assigned to at most 10 groups')
      return
    }
    setImportGroupNames((existing) => [...existing, name])
    setImportGroupInput('')
  }
  function toggleImportGroup(name: string) {
    if (importGroupNames.some((groupName) => groupName.toLocaleLowerCase() === name.toLocaleLowerCase())) {
      setImportGroupNames((existing) => existing.filter((groupName) => groupName.toLocaleLowerCase() !== name.toLocaleLowerCase()))
      return
    }
    if (importGroupNames.length >= 10) {
      toast('An import can be assigned to at most 10 groups')
      return
    }
    setImportGroupNames((existing) => [...existing, name])
  }
  function toggleSelectedContact(contact: Contact) {
    const key = contact.id ?? contact.phone
    setSelectedContactIds((existing) => existing.includes(key)
      ? existing.filter((item) => item !== key)
      : [...existing, key])
  }
  async function deleteSelectedContacts() {
    if (!selectedContactIds.length) return
    if (!window.confirm(`Delete ${selectedContactIds.length} selected contact${selectedContactIds.length === 1 ? '' : 's'} permanently?`)) return
    if (mode === 'supabase') {
      try {
        const result = await apiRequest<{ deleted: number; deletedIds: string[] }>('/api/contacts/bulk-delete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ contactIds: selectedContactIds }),
        })
        const deletedIds = new Set(result.deletedIds)
        setContacts((existing) => existing.filter((contact) => !deletedIds.has(contact.id ?? contact.phone)))
        setContactGroups((existing) => existing.map((group) => ({ ...group, contactIds: group.contactIds.filter((id) => !deletedIds.has(id)) })))
        if (result.deleted < selectedContactIds.length) {
          setSelectedContactIds((existing) => existing.filter((id) => !deletedIds.has(id)))
          toast(`${result.deleted} of ${selectedContactIds.length} selected contacts were deleted. Some records may belong to another account or no longer exist.`)
          return
        }
        toast(`${result.deleted} contacts deleted from the database`)
      } catch (error) {
        toast(error instanceof Error ? error.message : 'Unable to delete selected contacts.')
        return
      }
    } else {
      setContacts((existing) => existing.filter((contact) => !selectedContactIds.includes(contact.id ?? contact.phone)))
      setContactGroups((existing) => existing.map((group) => ({ ...group, contactIds: [] })))
      toast(`${selectedContactIds.length} contacts deleted from the demo`)
    }
    setSelectedContactIds([])
  }
  async function deleteGroup(group: ContactGroup) {
    const count = contacts.filter((contact) => contact.id
      ? group.contactIds.includes(contact.id)
      : contactGroupNames(contact, contactGroups).includes(group.name)).length
    if (!window.confirm(`Delete all ${count} contacts in "${group.name}" and remove the group? This cannot be undone.`)) return
    if (mode === 'supabase') {
      try {
        const result = await apiRequest<{ deletedContacts: number }>(`/api/contact-groups/${group.id}?deleteContacts=true`, { method: 'DELETE' })
        setContacts((existing) => existing.filter((contact) => !contact.id || !group.contactIds.includes(contact.id)))
        setContactGroups((existing) => existing.filter((item) => item.id !== group.id))
        toast(`${result.deletedContacts} contacts deleted with the "${group.name}" group`)
      } catch (error) {
        toast(error instanceof Error ? error.message : 'Unable to delete the group.')
        return
      }
    } else {
      setContacts((existing) => existing.filter((contact) => !contactGroupNames(contact, contactGroups).includes(group.name)))
      setContactGroups((existing) => existing.filter((item) => item.id !== group.id))
      toast(`"${group.name}" and its demo contacts were deleted`)
    }
  }
  function campaignEligibleCount() {
    const selectedGroup = contactGroups.find((group) => group.id === campaignGroupId)
    return contacts.filter((contact) =>
      contact.optedIn && Boolean(contact.consentAt)
      && (!campaignCategory || contact.category === campaignCategory)
      && (!campaignGroupId || Boolean(selectedGroup && contactGroupNames(contact, contactGroups).includes(selectedGroup.name))),
    ).length
  }
  async function addContact(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!contactName.trim() || !contactPhone.trim()) return
    const normalizedPhone = contactPhone.trim().replace(/[\s()-]/g, '')
    if (!/^\+?[1-9]\d{7,14}$/.test(normalizedPhone)) { toast('Enter a valid international phone number'); return }
    if (contacts.some((contact) => contact.phone.replace(/[^+\d]/g, '') === normalizedPhone)) { toast('That phone number is already in your contacts'); return }
    const name = contactName.trim()
    const initials = name.split(' ').map((part) => part[0]).slice(0, 2).join('').toUpperCase()
    const contactData = { name, phone: normalizedPhone, city: 'Not set', category: newCategory, source: 'Manual' }
    if (mode === 'supabase') {
      try {
        const result = await apiRequest<{ contacts: Record<string, unknown>[] }>('/api/contacts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ contact: contactData }),
        })
        setContacts((existing) => [...result.contacts.map((contact, index) => mapApiContact(contact, index)), ...existing])
      } catch (error) {
        toast(error instanceof Error ? error.message : 'Unable to save contact.')
        return
      }
    } else {
      setContacts((existing) => [{ name, phone: contactPhone.trim(), city: 'Not set', category: newCategory, status: newCategory === 'Lead' ? 'New' : newCategory === 'Guest' ? 'New guest' : 'Converted', source: 'Manual', optedIn: false, initials, color: 'avatar-lilac' }, ...existing])
    }
    setContactName(''); setContactPhone(''); setNewCategory('Lead'); setContactModal(false); toast(`Contact added to ${newCategory.toLowerCase()}s`)
  }
  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!draft.trim()) return
    if (mode === 'supabase') {
      if (!current.id) { toast('Select a saved contact before replying'); return }
      try {
        await apiRequest('/api/whatsapp/send', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ contactId: current.id, text: draft.trim() }),
        })
        const message = { text: draft.trim(), time: new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }), createdAt: new Date().toISOString(), from: 'me' as const, status: 'sent' }
        const key = current.id ?? current.name
        setMessages((existing) => ({ ...existing, [key]: [...(existing[key] ?? []), message] }))
        setContacts((existing) => existing.map((contact) => contact.id === current.id ? { ...contact, handoffRequestedAt: null } : contact))
        setDraft('')
        toast('WhatsApp message sent')
      } catch (error) {
        toast(error instanceof Error ? error.message : 'Unable to send WhatsApp message.')
      }
      return
    }
    const key = current.id ?? current.name
    const next = [...(messages[key] ?? []), { text: draft.trim(), time: new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }), from: 'me' as const }]
    setMessages((existing) => ({ ...existing, [key]: next })); setDraft(''); toast('Demo reply added — not sent to WhatsApp')
  }
  async function readImportFile(file?: File) {
    if (!file) return
    setImportError('')
    try {
      const rows = file.name.toLowerCase().endsWith('.xlsx')
        ? (await readSheet(file)).map((row) => row.map((cell) => cell instanceof Date ? cell.toISOString() : String(cell ?? '')))
        : parseCSV(await file.text())
      if (rows.length < 2) throw new Error('This CSV does not contain any contact rows.')
      const headers = rows[0].map((value) => value.trim().toLowerCase().replace(/[ -]+/g, '_'))
      const nameIndex = headers.findIndex((value) => ['name', 'full_name', 'fullname', 'contact_name'].includes(value))
      const phoneIndex = headers.findIndex((value) => ['phone', 'whatsapp_number', 'whatsapp', 'mobile', 'phone_number'].includes(value))
      const cityIndex = headers.findIndex((value) => value === 'city')
      const categoryIndex = headers.findIndex((value) => value === 'category')
      const sourceIndex = headers.findIndex((value) => value === 'lead_source' || value === 'source')
      const emailIndex = headers.findIndex((value) => value === 'email')
      if (nameIndex < 0 || phoneIndex < 0) throw new Error('Could not detect name and phone columns. Use headers named name and phone.')
      const filePhones = new Set<string>()
      const mapped: Contact[] = []
      let invalidCount = 0
      for (const row of rows.slice(1)) {
        const name = row[nameIndex]?.trim() ?? ''
        const phone = row[phoneIndex]?.trim() ?? ''
        const digits = phone.replace(/[\s().-]/g, '').replace(/^\+/, '')
        const normalizedPhone = `+${digits}`
        if (!name || !/^\+[1-9]\d{7,14}$/.test(normalizedPhone) || filePhones.has(normalizedPhone)) { invalidCount++; continue }
        filePhones.add(normalizedPhone)
        const rawCategory = row[categoryIndex]?.trim().toLowerCase()
        const category: Contact['category'] = rawCategory?.startsWith('guest') ? 'Guest' : rawCategory?.startsWith('customer') ? 'Customer' : 'Lead'
        const initials = name.split(' ').map((part) => part[0]).slice(0, 2).join('').toUpperCase()
        mapped.push({ name, phone: normalizedPhone, city: row[cityIndex]?.trim() || 'Not set', category, status: category === 'Lead' ? 'New' : category === 'Guest' ? 'New guest' : 'Converted', source: row[sourceIndex]?.trim() || 'CSV import', optedIn: false, initials, color: 'avatar-lilac', email: row[emailIndex]?.trim() })
      }
      setImportRows(mapped)
      setImportError(mapped.length
        ? `${invalidCount} rows skipped for missing fields, invalid phone numbers, or duplicates within the file.`
        : 'No valid contacts found. Check that the file has name and phone columns with international phone numbers.')
    } catch (error) {
      setImportRows([])
      setImportError(error instanceof Error ? error.message : 'Unable to read this CSV file.')
    }
  }
  async function finishImport() {
    if (!importGroupNames.length) {
      setImportError('Add at least one group before importing contacts.')
      return
    }

    setImporting(true)
    setImportProgress(0)
    let importedCount = 0
    if (mode === 'supabase') {
      const knownPhones = new Set(contacts.map((contact) => contact.phone.replace(/[^+\d]/g, '')))
      let processedCount = 0
      try {
        for (let offset = 0; offset < importRows.length; offset += 100) {
          const batch = importRows.slice(offset, offset + 100)
          const result = await apiRequest<{ contacts: Record<string, unknown>[]; groups: ContactGroup[] }>('/api/contacts', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: AbortSignal.timeout(60_000),
            body: JSON.stringify({
              contacts: batch.map(({ name, phone, email, city, category, source }) => ({ name, phone, email, city, category, source })),
              groupNames: importGroupNames,
            }),
          })
          const rows = result.contacts.map((contact, index) => mapApiContact(contact, offset + index))
          for (const contact of rows) {
            const phone = contact.phone.replace(/[^+\d]/g, '')
            if (!knownPhones.has(phone)) importedCount++
            knownPhones.add(phone)
          }
          setContacts((existing) => {
            const next = [...existing]
            for (const contact of rows) {
              const index = next.findIndex((item) => item.id === contact.id || item.phone.replace(/[^+\d]/g, '') === contact.phone.replace(/[^+\d]/g, ''))
              if (index < 0) next.unshift(contact)
              else next[index] = contact
            }
            return next
          })
          setContactGroups((existing) => {
            const merged = [...existing]
            for (const group of result.groups) {
              const index = merged.findIndex((item) => item.id === group.id)
              if (index < 0) merged.push(group)
              else merged[index] = { ...merged[index], contactIds: [...new Set([...merged[index].contactIds, ...group.contactIds])] }
            }
            return merged
          })
          processedCount += batch.length
          setImportProgress(processedCount)
        }
      } catch (error) {
        setImportError(`Import stopped after ${processedCount} of ${importRows.length} contacts. ${error instanceof Error ? error.message : 'Unable to import contacts.'} You can retry safely; existing phone numbers will be added to the selected groups.`)
        setImporting(false)
        return
      }
    } else {
      const existingPhones = new Set(contacts.map((contact) => contact.phone.replace(/[^+\d]/g, '')))
      importedCount = importRows.filter((contact) => !existingPhones.has(contact.phone.replace(/[^+\d]/g, ''))).length
      setContacts((existing) => {
        const updated = [...existing]
        for (const imported of importRows) {
          const phone = imported.phone.replace(/[^+\d]/g, '')
          const index = updated.findIndex((contact) => contact.phone.replace(/[^+\d]/g, '') === phone)
          if (index >= 0) {
            updated[index] = { ...updated[index], groupNames: [...new Set([...(updated[index].groupNames ?? []), ...importGroupNames])] }
          } else {
            updated.unshift({ ...imported, groupNames: importGroupNames })
          }
        }
        return updated
      })
      setContactGroups((existing) => {
        const merged = [...existing]
        for (const name of importGroupNames) {
          if (!merged.some((group) => group.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
            merged.push({ id: `demo-${name.toLocaleLowerCase()}`, name, contactIds: [] })
          }
        }
        return merged
      })
      importedCount = importRows.filter((contact) => !existingPhones.has(contact.phone.replace(/[^+\d]/g, ''))).length
    }
    let refreshError = ''
    if (mode === 'supabase') {
      try {
        const contactData = await apiRequest<{ contacts: Record<string, unknown>[] }>('/api/contacts', {
          signal: AbortSignal.timeout(15_000),
        })
        setContacts(contactData.contacts.map(mapApiContact))
      } catch (error) {
        refreshError = error instanceof Error ? error.message : 'Unable to refresh saved leads.'
      }
    }
    const groupedCount = importRows.length
    const groupCount = importGroupNames.length
    const shouldReturnToAudience = returnToCampaignAudience
    setImporting(false)
    resetImport()
    toast(refreshError
      ? `${groupedCount} contacts assigned to ${groupCount} groups; ${importedCount} new contacts added. Import succeeded, but the list could not refresh: ${refreshError}`
      : `${groupedCount} contacts assigned to ${groupCount} groups; ${importedCount} new contacts added without marketing consent. Lead list refreshed.`)
    if (shouldReturnToAudience) {
      setCampaignStep(2)
      setCampaignModal(true)
    } else {
      setSearch('')
      if (importRows.every((contact) => contact.category === 'Lead')) {
        setPage('Leads')
        setFilter('Lead')
      } else {
        setPage('Contacts')
        setFilter('All')
      }
    }
  }
  function downloadSampleCSV() {
    const csv = 'name,phone,email,city,category,lead_source\nRahul,+919876543210,rahul@example.com,Hyderabad,Lead,Website\nAyesha,+919876543211,ayesha@example.com,Khammam,Guest,Instagram'
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
    link.download = 'spido-contacts-sample.csv'
    link.click()
    URL.revokeObjectURL(link.href)
  }
  async function convertContact(contact: Contact) {
    if (mode === 'supabase') {
      if (!contact.id) { toast('Contact ID is missing; refresh the page and try again'); return }
      try {
        const result = await apiRequest<{ contact: Record<string, unknown> }>(`/api/contacts/${contact.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ category: 'Customer' }),
        })
        setContacts((existing) => existing.map((item, index) => item.id === contact.id ? mapApiContact(result.contact, index) : item))
      } catch (error) {
        toast(error instanceof Error ? error.message : 'Unable to update contact.')
        return
      }
    } else {
      setContacts((existing) => existing.map((item) => item.name === contact.name ? { ...item, category: 'Customer', status: 'Converted' } : item))
    }
    toast(`${contact.name} moved to customers`)
  }

  async function updateConsent(contact: Contact, optedIn: boolean) {
    if (optedIn) {
      setConsentContact(contact)
      setConsentSource(contact.consentSource ?? '')
      return
    }
    if (!window.confirm(`Opt ${contact.name} out of marketing messages?`)) return
    if (mode === 'supabase') {
      if (!contact.id) { toast('Contact ID is missing; refresh the page and try again'); return }
      try {
        const result = await apiRequest<{ contact: Record<string, unknown> }>(`/api/contacts/${contact.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ optedIn: false }),
        })
        setContacts((existing) => existing.map((item, index) => item.id === contact.id ? mapApiContact(result.contact, index) : item))
      } catch (error) {
        toast(error instanceof Error ? error.message : 'Unable to record opt-out.')
        return
      }
    } else {
      setContacts((existing) => existing.map((item) => item.id === contact.id && item.name === contact.name ? { ...item, optedIn: false, consentAt: null } : item))
    }
    toast(`${contact.name} opted out of marketing messages`)
  }

  async function saveConsent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!consentContact || !consentSource.trim()) return
    if (mode === 'supabase') {
      if (!consentContact.id) { toast('Contact ID is missing; refresh the page and try again'); return }
      try {
        const result = await apiRequest<{ contact: Record<string, unknown> }>(`/api/contacts/${consentContact.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ optedIn: true, consentSource }),
        })
        setContacts((existing) => existing.map((item, index) => item.id === consentContact.id ? mapApiContact(result.contact, index) : item))
      } catch (error) {
        toast(error instanceof Error ? error.message : 'Unable to record consent.')
        return
      }
    } else {
      setContacts((existing) => existing.map((item) => item.name === consentContact.name ? { ...item, optedIn: true, consentSource: consentSource.trim(), consentAt: new Date().toISOString() } : item))
    }
    setConsentContact(null)
    setConsentSource('')
    toast(`Marketing consent recorded for ${consentContact.name}`)
  }

  async function saveCampaignDraft() {
    if (!campaignName.trim()) { toast('Enter a campaign name'); return }
    if (campaignSchedule && new Date(campaignSchedule).getTime() <= Date.now()) {
      toast('Choose a future campaign date and time.')
      return
    }
    if (mode === 'supabase') {
      try {
        const result = await apiRequest<{ campaign: CampaignRecord }>('/api/campaigns', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: campaignName.trim(),
            templateName: campaignTemplate || null,
            templateLanguage: templates.find((template) => template.name === campaignTemplate)?.language ?? 'en_US',
            templateParameters: campaignParameters.split('\n').map((value) => value.trim()).filter(Boolean),
            audienceCategory: campaignCategory || null,
            audienceGroupId: campaignGroupId || null,
            scheduledAt: campaignSchedule ? new Date(campaignSchedule).toISOString() : null,
          }),
        })
        setCampaigns((existing) => [result.campaign, ...existing])
      } catch (error) {
        toast(error instanceof Error ? error.message : 'Unable to save campaign.')
        return
      }
    } else {
      setCampaigns((existing) => [{
        id: `demo-${Date.now()}`,
        name: campaignName.trim(),
        status: 'draft',
        template_name: campaignTemplate || null,
        template_language: 'en_US',
        audience_category: campaignCategory || null,
        audience_group_id: campaignGroupId || null,
        scheduled_at: null,
        total_recipients: 0,
        sent_count: 0,
        failed_count: 0,
        created_at: new Date().toISOString(),
      }, ...existing])
    }
    setCampaignModal(false)
    setCampaignName('')
    setCampaignTemplate('')
    setCampaignParameters('')
    setCampaignCategory('')
    setCampaignGroupId('')
    setCampaignSchedule('')
    toast(campaignSchedule ? 'Campaign scheduled; the Vercel Hobby worker checks once daily.' : 'Campaign saved as a draft')
  }

  async function sendCampaignBatch(campaignId: string) {
    if (mode !== 'supabase') { toast('Connect Supabase and WhatsApp Cloud API before sending'); return }
    if (!window.confirm('Send the next batch of up to 10 eligible, opted-in recipients using the approved WhatsApp template?')) return
    let result: { sent: number; failed: number; remaining: number; message: string }
    try {
      result = await apiRequest<{ sent: number; failed: number; remaining: number; message: string }>(`/api/campaigns/${campaignId}/send`, { method: 'POST' })
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Unable to send campaign batch.')
      return
    }
    try {
      const [refreshed, refreshedAnalytics] = await Promise.all([
        apiRequest<{ campaigns: CampaignRecord[] }>('/api/campaigns'),
        apiRequest<{ analytics: AnalyticsRecord }>('/api/analytics'),
      ])
      setCampaigns(refreshed.campaigns)
      setAnalytics(refreshedAnalytics.analytics)
      toast(`${result.message} Sent ${result.sent}; failed ${result.failed}; remaining ${result.remaining}.`)
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'Workspace data could not be refreshed.'
      toast(`Batch processed: ${result.sent} sent, ${result.failed} failed, ${result.remaining} remaining. Refresh the page to see current data. ${detail}`)
    }
  }

  async function syncTemplates() {
    if (mode !== 'supabase') { toast('Connect WhatsApp Cloud API to sync approved templates'); return }
    try {
      const result = await apiRequest<{ templates: TemplateRecord[] }>('/api/whatsapp/templates')
      setTemplates(result.templates)
      toast(`${result.templates.length} WhatsApp templates synced`)
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Unable to sync WhatsApp templates.')
    }
  }

  function startTemplateCreation() {
    setTemplateStep('type')
    setTemplateKind('HEADER')
    setTemplateDraftName('')
    setTemplateDraftCategory('UTILITY')
    setTemplateDraftLanguage('en_US')
    setTemplateDraftHeaderFormat('TEXT')
    setTemplateDraftHeader('')
    setTemplateDraftMedia(null)
    setTemplateDraftBody('')
    setTemplateModal(true)
  }
  async function createTemplate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (mode !== 'supabase') { toast('Connect WhatsApp Cloud API before creating templates'); return }
    setTemplateSubmitting(true)
    try {
      const formData = new FormData()
      formData.set('details', JSON.stringify({
        name: templateDraftName,
        category: templateDraftCategory,
        language: templateDraftLanguage,
        headerFormat: templateDraftHeaderFormat,
        header: templateDraftHeader,
        body: templateDraftBody,
      }))
      if (templateDraftMedia) formData.set('file', templateDraftMedia)
      await apiRequest('/api/whatsapp/templates', { method: 'POST', body: formData })
      setTemplateModal(false)
      setTemplateDraftName('')
      setTemplateDraftHeader('')
      setTemplateDraftMedia(null)
      setTemplateDraftBody('')
      await syncTemplates()
      toast('Template submitted to Meta for review; sending is enabled only after approval')
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Unable to submit template.')
    } finally {
      setTemplateSubmitting(false)
    }
  }

  async function uploadMedia(file?: File) {
    if (!file) return
    if (mode !== 'supabase') { toast('Connect Supabase to upload media'); return }
    const formData = new FormData()
    formData.set('file', file)
    try {
      const result = await apiRequest<{ asset: MediaRecord }>('/api/media', { method: 'POST', body: formData })
      setMediaAssets((existing) => [result.asset, ...existing])
      toast(`${file.name} uploaded`)
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Unable to upload media.')
    }
  }

  async function deleteMedia(asset: MediaRecord) {
    if (mode !== 'supabase') { toast('Demo media cannot be deleted'); return }
    try {
      await apiRequest(`/api/media/${asset.id}`, { method: 'DELETE' })
      setMediaAssets((existing) => existing.filter((item) => item.id !== asset.id))
      toast(`${asset.name} removed`)
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Unable to delete media.')
    }
  }

  async function saveAutomation(id: string | undefined, name: string, trigger: string, configuration: Record<string, unknown>): Promise<AutomationRecord> {
    if (mode !== 'supabase') {
      const existing = id ? automations.find((automation) => automation.id === id) : undefined
      const saved: AutomationRecord = {
        id: id ?? `demo-${Date.now()}`,
        name,
        trigger_type: trigger,
        configuration,
        is_active: false,
        created_at: existing?.created_at ?? new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }
      setAutomations((items) => id ? items.map((item) => item.id === id ? saved : item) : [saved, ...items])
      toast('Flow saved as a local draft')
      return saved
    }
    const result = await apiRequest<{ automation: AutomationRecord }>(id ? `/api/automations/${id}` : '/api/automations', {
      method: id ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, trigger, configuration, active: false }),
    })
    setAutomations((items) => id
      ? items.map((item) => item.id === id ? result.automation : item)
      : [result.automation, ...items])
    toast('Bot flow draft saved.')
    return result.automation
  }

  async function deleteAutomation(id: string) {
    if (mode === 'supabase') {
      try {
        await apiRequest(`/api/automations/${id}`, { method: 'DELETE' })
      } catch (error) {
        toast(error instanceof Error ? error.message : 'Unable to delete bot flow.')
        return
      }
    }
    setAutomations((items) => items.filter((item) => item.id !== id))
    toast('Bot flow deleted')
  }

  async function toggleAutomation(id: string, active: boolean) {
    if (mode !== 'supabase') {
      toast('Connect Supabase and WhatsApp before activating a bot flow.')
      return
    }
    try {
      const result = await apiRequest<{ automation: AutomationRecord }>(`/api/automations/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ active }),
      })
      setAutomations((items) => items.map((item) => item.id === id ? result.automation : item))
      toast(active ? 'Bot flow activated for new inbound WhatsApp messages.' : 'Bot flow paused.')
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Unable to update bot flow status.')
    }
  }

  async function saveSettings(next: SettingsRecord) {
    if (mode !== 'supabase') { setSettings(next); toast('Settings saved in this preview session'); return }
    try {
      const result = await apiRequest<{ settings: SettingsRecord }>('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspaceName: next.workspace_name,
          workspaceSlug: next.workspace_slug,
          businessDescription: next.business_description,
          timezone: next.timezone,
        }),
      })
      setSettings(result.settings)
      toast('Workspace settings saved')
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Unable to save workspace settings.')
    }
  }
  const copy = pageCopy[page] ?? pageCopy.Overview

  return <main className="app-frame">
    <aside className="sidebar">
      <button className="brand-lockup" onClick={() => setPage('Overview')} aria-label="Spido home"><span className="brand-symbol"><span /></span><span className="brand-words"><strong>spido</strong><small>WHATSAPP WORKSPACE</small></span></button>
      <div className="workspace-switch"><div className="workspace-mark">S</div><span><strong>{settings.workspace_name}</strong><small>{mode === 'demo' ? 'Local demo workspace' : 'Supabase-connected workspace'}</small></span><ChevronDown size={15} /></div>
      <nav className="side-nav" aria-label="Main navigation">{navGroups.map((group) => <div className="nav-group" key={group.title}><div className="nav-label">{group.title}</div>{group.items.map(({ label, icon: Icon }) => <button key={label} onClick={() => { if (label === 'Create campaign') { setCampaignName(''); setCampaignTemplate(''); setCampaignParameters(''); setCampaignCategory(''); setCampaignGroupId(''); setCampaignStep(1); setCampaignModal(true); return } if (label === 'Leads') setFilter('Lead'); else if (label === 'Guests') setFilter('Guest'); else if (label === 'Customers') setFilter('Customer'); else if (label === 'Contacts') setFilter('All'); setPage(label) }} className={`nav-link ${page === label ? 'nav-active' : ''}`}><Icon size={17} strokeWidth={1.8} /><span>{label}</span>{mode === 'demo' && label === 'WhatsApp Chats' && <i className="nav-count">4</i>}</button>)}</div>)}</nav>
      <div className="sidebar-spacer" />
      <div className="help-card"><div className="help-icon"><LifeBuoy size={18} /></div><strong>Need a hand?</strong><p>Review the setup steps for your Spido workspace.</p><button onClick={() => setPage('Integration')}>Integration setup <ArrowRight size={13} /></button></div>
      <form action={logoutDemoAction} className="profile-form"><button className="profile-row" type="submit" title="Sign out"><span className="profile-avatar">SP</span><span className="profile-copy"><strong>Workspace owner</strong><small>{mode === 'demo' ? 'Local test access' : 'Authenticated account'}</small></span><LogOut size={17} /></button></form>
    </aside>

    <section className="main-column">
      <header className="topbar"><button className="mobile-menu" aria-label="Open navigation" onClick={() => toast('Use the workspace navigation to switch sections')}><Menu size={19} /></button><div className="breadcrumbs"><span>{settings.workspace_name}</span><ChevronRight size={14} /><strong>{page}</strong></div><div className="topbar-actions"><span className="demo-pill"><i /> {mode === 'demo' ? 'DEMO MODE' : 'SUPABASE DATA'}</span><button className="icon-button" aria-label={unreadInboundCount ? `Notifications, ${unreadInboundCount} new messages` : 'Notifications'} onClick={() => { setUnreadInboundCount(0); toast(unreadInboundCount ? 'New-message notifications cleared' : 'No new WhatsApp messages') }}><Bell size={18} />{unreadInboundCount > 0 && <i className="notification-dot" />}</button><button className="help-button" onClick={() => setPage('Integration')}><CircleHelp size={17} /><span>Help</span></button></div></header>
      <div className="page-content">
        {mode === 'demo' ? <div className="demo-notice"><span className="notice-icon"><Activity size={15} /></span><span><strong>Preview workspace</strong> — sample data and interactions only. No messages are sent and changes reset on refresh.</span><button aria-label="Dismiss notice" onClick={(event) => event.currentTarget.parentElement?.remove()}><X size={15} /></button></div> : <div className="demo-notice"><span className="notice-icon"><ShieldCheck size={15} /></span><span><strong>Connected workspace</strong> — your records are stored in Supabase. WhatsApp sending still requires approved account configuration and consent.</span></div>}
        {backendError && <div className="backend-error" role="alert"><ShieldCheck size={15} /><span><strong>Some workspace data could not be loaded.</strong> {backendError}</span></div>}
        <div className="page-heading"><div><div className="eyebrow">{copy.eyebrow}</div><h1 className="font-serif">{copy.title}</h1><p>{copy.description}</p></div><div className="heading-actions">{page === 'Overview' && <button className="date-select" onClick={() => toast('Showing the last 30 days')}><CalendarDays size={15} /> Last 30 days <ChevronDown size={14} /></button>}        {['Contacts', 'Groups'].includes(page) && <><Button onClick={() => setImportModal(true)}><CloudUpload size={16} /> Import leads</Button>{page === 'Contacts' && <Button kind="primary" onClick={() => setContactModal(true)}><Plus size={16} /> Add contact</Button>}</>}{page === 'Campaigns' && <Button kind="primary" onClick={() => { setCampaignName(''); setCampaignTemplate(''); setCampaignParameters(''); setCampaignCategory(''); setCampaignGroupId(''); setCampaignStep(1); setCampaignModal(true) }}><Plus size={16} /> Create campaign</Button>}{page === 'WhatsApp Chats' && <Button onClick={() => toast('Select a contact to open its conversation')}><MoreHorizontal size={17} /></Button>}</div></div>

        {page === 'Overview' && (mode === 'demo' ? <Overview contacts={contacts} leads={totalLeads} guests={totalGuests} go={setPage} /> : <ConnectedOverview contacts={contacts} analytics={analytics} campaigns={campaigns} messages={messages} go={setPage} />)}
        {page === 'Groups' && <GroupsPage contacts={contacts} groups={contactGroups} onImport={() => setImportModal(true)} onOpenContacts={(group) => { setSearch(group.name); setFilter('All'); setPage('Contacts') }} onCreateCampaign={(group) => { setCampaignName(''); setCampaignTemplate(''); setCampaignParameters(''); setCampaignCategory(''); setCampaignGroupId(group.id); setCampaignStep(1); setCampaignModal(true) }} onDeleteGroup={deleteGroup} />}
        {['Contacts', 'Leads', 'Guests', 'Customers'].includes(page) && (mode === 'demo' ? <ContactsPage contacts={visibleContacts} groups={contactGroups} allCount={contacts.length} leads={totalLeads} guests={totalGuests} search={search} setSearch={setSearch} filter={filter} setFilter={setFilter} onConvert={convertContact} onAdd={() => setContactModal(true)} onImport={() => setImportModal(true)} selectedIds={selectedContactIds} onToggleSelected={toggleSelectedContact} onDeleteSelected={deleteSelectedContacts} onDeleteGroup={deleteGroup} /> : <ConnectedContactsPage contacts={visibleContacts} groups={contactGroups} allCount={contacts.length} leads={totalLeads} guests={totalGuests} search={search} setSearch={setSearch} filter={filter} setFilter={setFilter} onConvert={convertContact} onConsent={updateConsent} onAdd={() => setContactModal(true)} onImport={() => setImportModal(true)} selectedIds={selectedContactIds} onToggleSelected={toggleSelectedContact} onDeleteSelected={deleteSelectedContacts} onDeleteGroup={deleteGroup} />)}
        {page === 'WhatsApp Chats' && (mode === 'demo' ? <InboxPage contacts={contacts} activeChat={activeChat} setActiveChat={setActiveChat} messages={messages[activeChat] ?? []} draft={draft} setDraft={setDraft} onSend={sendMessage} chatFilter={chatFilter} setChatFilter={setChatFilter} current={current} /> : <ConnectedInboxPage contacts={contacts} activeChat={activeChat} setActiveChat={setActiveChat} messages={messages[current.id ?? current.name] ?? []} allMessages={messages} draft={draft} setDraft={setDraft} onSend={sendMessage} current={current} />)}
        {page === 'Campaigns' && (mode === 'demo' ? <CampaignsPage campaigns={campaigns} groups={contactGroups} onCreate={() => { setCampaignName(''); setCampaignTemplate(''); setCampaignParameters(''); setCampaignCategory(''); setCampaignGroupId(''); setCampaignStep(1); setCampaignModal(true) }} /> : <ConnectedCampaignsPage campaigns={campaigns} groups={contactGroups} onCreate={() => { setCampaignName(''); setCampaignTemplate(''); setCampaignParameters(''); setCampaignCategory(''); setCampaignGroupId(''); setCampaignStep(1); setCampaignModal(true) }} onSend={sendCampaignBatch} />)}
        {page === 'Scheduled' && (mode === 'demo' ? <ScheduledPage /> : <ConnectedScheduledPage campaigns={campaigns.filter((campaign) => campaign.status === 'scheduled')} />)}
        {page === 'Templates' && (mode === 'demo' ? <TemplatesPage onToast={toast} /> : <ConnectedTemplatesPage templates={templates} onSync={syncTemplates} onCreate={startTemplateCreation} />)}
        {page === 'Media Library' && (mode === 'demo' ? <MediaPage onToast={toast} /> : <ConnectedMediaPage assets={mediaAssets} onUpload={uploadMedia} onDelete={deleteMedia} />)}
        {page === 'Automation' && <AutomationPage mode={mode} automations={automations} onSave={saveAutomation} onDelete={deleteAutomation} onToggleActive={toggleAutomation} onToast={toast} />}
        {page === 'Analytics' && (mode === 'demo' ? <AnalyticsPage /> : <ConnectedAnalyticsPage analytics={analytics} />)}
        {page === 'Team' && (mode === 'demo' ? <TeamPage onToast={toast} /> : <ConnectedTeamPage />)}
        {page === 'Integration' && (mode === 'demo' ? <IntegrationPage onToast={toast} /> : <ConnectedIntegrationPage status={whatsappStatus} onRefresh={async () => { try { const status = await apiRequest<{ connected: boolean; configured: boolean; displayPhoneNumber?: string; verifiedName?: string; webhookUrl?: string; webhookReady?: boolean; error?: string }>('/api/whatsapp/status'); setWhatsappStatus(status); toast(status.connected ? 'WhatsApp connection verified' : status.error ?? 'WhatsApp is not configured') } catch (error) { toast(error instanceof Error ? error.message : 'Unable to test WhatsApp connection.') } }} />)}
        {page === 'Settings' && (mode === 'demo' ? <SettingsPage onToast={toast} /> : <ConnectedSettingsPage settings={settings} onSave={saveSettings} />)}
      </div>
      <footer className="page-footer"><span>Spido WhatsApp Workspace</span><span>One Platform. Every Conversation. Every Campaign.</span><button onClick={() => toast(mode === 'demo' ? 'This is a non-persistent preview workspace.' : 'Workspace records are stored in Supabase; WhatsApp messaging depends on your Meta configuration.')}>{mode === 'demo' ? 'What’s this demo?' : 'Workspace status'}</button></footer>
    </section>

    {contactModal && <div className="modal-scrim" onMouseDown={(event) => { if (event.target === event.currentTarget) setContactModal(false) }}><form className="modal-card" onSubmit={addContact}><div className="modal-head"><div><span className="eyebrow">NEW RECORD</span><h2>Add a contact</h2></div><button type="button" className="icon-button" aria-label="Close" onClick={() => setContactModal(false)}><X size={18} /></button></div><p className="modal-description">Add a contact to your {mode === 'demo' ? 'local preview' : 'workspace'}. New records are opted out until consent is documented.</p><label className="field-label">Full name<input autoFocus required value={contactName} onChange={(event) => setContactName(event.target.value)} placeholder="e.g. Jordan Lee" /></label><label className="field-label">WhatsApp number<input required value={contactPhone} onChange={(event) => setContactPhone(event.target.value)} placeholder="+1 555 123 4567" /></label><label className="field-label">Category<select value={newCategory} onChange={(event) => setNewCategory(event.target.value as Contact['category'])}><option>Lead</option><option>Guest</option><option>Customer</option></select></label><div className="consent-note"><ShieldCheck size={16} /><span>Adding a phone number does not grant marketing consent.</span></div><div className="modal-actions"><Button onClick={() => setContactModal(false)}>Cancel</Button><button className="action-button action-primary" type="submit"><Plus size={15} /> Add contact</button></div></form></div>}
    {importModal && (
      <div className="modal-scrim" onMouseDown={(event) => { if (event.target === event.currentTarget) resetImport() }}>
        <div className="modal-card">
          <div className="modal-head">
            <div><span className="eyebrow">LEAD IMPORT</span><h2>Upload leads to a group</h2></div>
            <button className="icon-button" aria-label="Close import" disabled={importing} onClick={resetImport}><X size={18} /></button>
          </div>
          <p className="modal-description">Choose the group for these leads first. You can select multiple groups or create a new one. Existing contacts will be added to the selected groups too.</p>
          <section className="import-group-section" aria-label="Choose groups for this import">
            <div className="import-step-heading">
              <span className="import-step-number">1</span>
              <span><strong>Choose group(s) <i>Required</i></strong><small>Every lead in this upload will be assigned to these groups.</small></span>
            </div>
            {contactGroups.length > 0 ? (
              <div className="import-existing-groups" aria-label="Existing groups">
                {contactGroups.map((group) => {
                  const selected = importGroupNames.some((name) => name.toLocaleLowerCase() === group.name.toLocaleLowerCase())
                  return <button type="button" key={group.id} aria-pressed={selected} className={`import-existing-group ${selected ? 'selected' : ''}`} onClick={() => toggleImportGroup(group.name)}>
                    {selected && <Check size={12} />}{group.name}
                  </button>
                })}
              </div>
            ) : <p className="import-no-groups">No saved groups yet. Create your first group below.</p>}
            <div className="import-group-control">
              <input aria-label="New group name" value={importGroupInput} onChange={(event) => setImportGroupInput(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); addImportGroup() } }} placeholder="Create a new group, e.g. Summer leads" />
              <Button onClick={addImportGroup}><Plus size={14} /> Create group</Button>
            </div>
            {importGroupNames.length > 0 && <div className="import-group-tags" aria-label="Selected groups">{importGroupNames.map((name) => <span className="import-group-tag" key={name}>{name}<button type="button" aria-label={`Remove ${name} group`} onClick={() => toggleImportGroup(name)}><X size={12} /></button></span>)}</div>}
            <small className="import-group-limit">Select up to 10 groups. At least one is required.</small>
          </section>
          <div className="import-step-heading import-upload-heading">
            <span className="import-step-number">2</span>
            <span><strong>Upload leads</strong><small>CSV or Excel workbook with name and phone columns.</small></span>
          </div>
          <label className={`upload-dropzone import-file-picker ${importGroupNames.length ? '' : 'import-file-disabled'}`}>
            <CloudUpload size={22} />
            <strong>{importGroupNames.length ? 'Choose a CSV or Excel file' : 'Choose a group before uploading'}</strong>
            <span>.csv or .xlsx</span>
            <input aria-label="Choose leads CSV or XLSX" type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" disabled={!importGroupNames.length || importing} onChange={(event) => readImportFile(event.target.files?.[0])} />
          </label>
          <button className="text-link sample-link" onClick={downloadSampleCSV}><Download size={13} /> Download sample CSV</button>
          {importError && <div className="import-result import-error" role="alert"><ShieldCheck size={15} /><span>{importError}</span></div>}
          {importRows.length > 0 && <>
            <div className="import-result"><Check size={15} /><span>{importRows.length} valid, unique leads ready to import into {importGroupNames.join(', ')}.</span></div>
            <div className="import-preview">{importRows.slice(0, 3).map((contact) => {
              const exists = contacts.some((item) => item.phone.replace(/[^+\d]/g, '') === contact.phone.replace(/[^+\d]/g, ''))
              return <div key={contact.phone}><strong>{contact.name}</strong><span>{contact.phone}</span><small>{exists ? 'Existing contact' : contact.category}</small></div>
            })}</div>
            {importing && <div className="import-upload-progress" role="status" aria-live="polite">
              <div className="import-upload-progress-heading"><span className="import-loading-spinner" aria-hidden="true" /><strong>Uploading leads</strong><span>{importProgress} of {importRows.length}</span><b>{Math.round(importProgress / importRows.length * 100)}%</b></div>
              <div className="import-upload-progress-track"><span className="import-upload-progress-value" style={{ width: `${Math.round(importProgress / importRows.length * 100)}%` }} /><i /></div>
              <small>Saving contacts in batches. This window will close when the import finishes.</small>
            </div>}
          </>}
          <div className="modal-actions">
            <Button onClick={resetImport} disabled={importing}>Cancel</Button>
            <button className="action-button action-primary" disabled={!importRows.length || !importGroupNames.length || importing} onClick={finishImport}><CloudUpload size={15} /> {importing ? 'Importing…' : `Import ${importRows.length || ''} leads`}</button>
          </div>
        </div>
      </div>
    )}
    {consentContact && <div className="modal-scrim" onMouseDown={(event) => { if (event.target === event.currentTarget) setConsentContact(null) }}><form className="modal-card" onSubmit={saveConsent}><div className="modal-head"><div><span className="eyebrow">CONSENT RECORD</span><h2>Confirm WhatsApp opt-in</h2></div><button type="button" className="icon-button" aria-label="Close" onClick={() => setConsentContact(null)}><X size={18} /></button></div><p className="modal-description">Record where {consentContact.name} explicitly agreed to receive WhatsApp marketing messages. Only record genuine consent.</p><label className="field-label">Consent source<input required value={consentSource} onChange={(event) => setConsentSource(event.target.value)} placeholder="e.g. Website opt-in form, 2026-12-16" /></label><div className="consent-note"><ShieldCheck size={16} /><span>Consent time is recorded when you save. Opt-out remains available from the contact list.</span></div><div className="modal-actions"><Button onClick={() => setConsentContact(null)}>Cancel</Button><button className="action-button action-primary" type="submit">Record consent</button></div></form></div>}
    {templateModal && <div className="modal-scrim" onMouseDown={(event) => { if (event.target === event.currentTarget && !templateSubmitting) setTemplateModal(false) }}>
      <div className={`modal-card template-creator ${templateStep === 'type' ? 'template-type-step' : ''}`}>
        {templateSubmitting && <div className="template-submit-overlay" role="status" aria-live="polite">
          <div className="template-submit-panel">
            <span className="template-upload-spinner" aria-hidden="true" />
            <strong>{templateDraftMedia ? 'Uploading your media…' : 'Submitting your template…'}</strong>
            <p>{templateDraftMedia ? 'Uploading the file and sending your template to Meta for review.' : 'Sending your template to Meta for review.'}</p>
            <span className="template-loading-track" aria-hidden="true"><i /></span>
            <small>This can take a little while. Please keep this window open.</small>
          </div>
        </div>}
        <div className="template-creator-heading">
          <span className="template-creator-icon"><Sparkles size={17} /></span>
          <div><span className="eyebrow">WHATSAPP TEMPLATE BUILDER</span><h2>{templateStep === 'type' ? 'Choose a template type' : 'Build your header template'}</h2><p>{templateStep === 'type' ? 'Start with the message format you want to send.' : 'Add a text, image, or video header. Meta reviews every template before it can be used.'}</p></div>
          <button type="button" className="icon-button" aria-label="Close template builder" disabled={templateSubmitting} onClick={() => setTemplateModal(false)}><X size={18} /></button>
        </div>
        {templateStep === 'type' ? <>
          <div className="template-type-grid">
            <button type="button" aria-pressed={templateKind === 'HEADER'} className={`template-type-card ${templateKind === 'HEADER' ? 'selected' : ''}`} onClick={() => setTemplateKind('HEADER')}>
              <span className="template-type-art"><FileText size={21} /></span>
              <strong>Header template</strong>
              <span>Create a single message with an optional text, image, or video header and a body.</span>
              <i>Available now</i>
            </button>
            <button type="button" aria-pressed="false" className="template-type-card template-type-disabled" disabled>
              <span className="template-type-art"><LayoutDashboard size={21} /></span>
              <strong>Carousel template</strong>
              <span>Showcase multiple cards with images, text, and action buttons.</span>
              <i>Coming soon</i>
            </button>
          </div>
          <div className="template-builder-footer"><Button onClick={() => setTemplateModal(false)}>Cancel</Button><Button kind="primary" onClick={() => setTemplateStep('details')}>Continue <ArrowRight size={15} /></Button></div>
        </> : <form className="template-editor-form" onSubmit={createTemplate}>
          <div className="template-editor-fields">
            <div className="template-form-section"><strong>Template details</strong><small>Choose how this message will be classified by WhatsApp.</small></div>
            <label className="field-label">Template name<input required maxLength={512} pattern="[a-z0-9_]+" value={templateDraftName} onChange={(event) => setTemplateDraftName(event.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))} placeholder="order_update" /><small>Lowercase letters, numbers, and underscores only.</small></label>
            <div className="template-form-row">
              <label className="field-label">Category<select value={templateDraftCategory} onChange={(event) => setTemplateDraftCategory(event.target.value)}><option value="UTILITY">Utility</option><option value="MARKETING">Marketing</option><option value="AUTHENTICATION">Authentication</option></select></label>
              <label className="field-label">Language<input required pattern="[a-z]{2}_[A-Z]{2}" value={templateDraftLanguage} onChange={(event) => setTemplateDraftLanguage(event.target.value)} placeholder="en_US" /></label>
            </div>
            <div className="template-form-section"><strong>Message content</strong><small>Preview updates as you write.</small></div>
            <label className="field-label">Header type<select value={templateDraftHeaderFormat} onChange={(event) => {
              const format = event.target.value
              if (format === 'NONE' || format === 'TEXT' || format === 'IMAGE' || format === 'VIDEO') {
                setTemplateDraftHeaderFormat(format)
              }
              setTemplateDraftHeader('')
              setTemplateDraftMedia(null)
            }}><option value="NONE">No header</option><option value="TEXT">Text</option><option value="IMAGE">Image</option><option value="VIDEO">Video</option></select></label>
            {templateDraftHeaderFormat === 'TEXT' && <label className="field-label">Text header<input required maxLength={60} value={templateDraftHeader} onChange={(event) => setTemplateDraftHeader(event.target.value)} placeholder="e.g. A little something for you" /><small>{templateDraftHeader.length}/60 characters · no variables in headers</small></label>}
            {(templateDraftHeaderFormat === 'IMAGE' || templateDraftHeaderFormat === 'VIDEO') && <label className="field-label">Choose {templateDraftHeaderFormat === 'IMAGE' ? 'image' : 'video'} header
              <input key={templateDraftHeaderFormat} className="template-media-picker" type="file" accept={templateDraftHeaderFormat === 'IMAGE' ? 'image/jpeg,image/png' : 'video/mp4'} required onChange={(event) => setTemplateDraftMedia(event.target.files?.[0] ?? null)} />
              <small>{templateDraftHeaderFormat === 'IMAGE' ? 'JPG or PNG · maximum 5 MB' : 'MP4 · maximum 16 MB'}</small>
            </label>}
            <label className="field-label">Message body<textarea required maxLength={1024} rows={5} value={templateDraftBody} onChange={(event) => setTemplateDraftBody(event.target.value)} placeholder="Hi {{1}}, your order is ready." /><small>Use numbered placeholders like {'{{1}}'} for personalization (up to 10).</small></label>
          </div>
          <aside className="template-live-preview">
            <div className="template-preview-title"><strong>Live preview</strong><small>Sample WhatsApp message</small></div>
            <div className="template-phone">
              <div className="template-phone-header"><span>‹</span><i>W</i><span><strong>Business</strong><small>online</small></span></div>
              <div className="template-preview-bubble">
                {templateDraftHeaderFormat === 'TEXT' && templateDraftHeader && <strong className="template-preview-header">{templateDraftHeader}</strong>}
                {templateDraftHeaderFormat === 'IMAGE' && templateMediaPreview && <img className="template-preview-media" src={templateMediaPreview} alt="Image header preview" />}
                {templateDraftHeaderFormat === 'VIDEO' && templateMediaPreview && <video className="template-preview-media" src={templateMediaPreview} controls playsInline />}
                {(templateDraftHeaderFormat === 'IMAGE' || templateDraftHeaderFormat === 'VIDEO') && !templateMediaPreview && <div className="template-preview-media-placeholder">{templateDraftHeaderFormat === 'IMAGE' ? <Image size={22} /> : <Video size={22} />}<span>{templateDraftHeaderFormat === 'IMAGE' ? 'Image' : 'Video'} preview</span></div>}
                <p>{templateDraftBody ? templateDraftBody.replace(/\{\{\s*(\d+)\s*\}\}/g, 'Example $1') : 'Your message body will appear here as you write.'}</p>
                <small>Now <CheckCheck size={11} /></small>
              </div>
            </div>
            <div className="template-review-note"><ShieldCheck size={14} /><span>Submitted templates stay pending until Meta approves them.</span></div>
          </aside>
          <div className="template-builder-footer template-editor-footer"><Button onClick={() => setTemplateStep('type')} disabled={templateSubmitting}><ChevronLeft size={15} /> Back</Button><span>Step 2 of 2</span><Button onClick={() => setTemplateModal(false)} disabled={templateSubmitting}>Cancel</Button><button className="action-button action-primary" type="submit" disabled={templateSubmitting}>{templateSubmitting ? 'Submitting…' : 'Submit to Meta'}</button></div>
        </form>}
      </div>
    </div>}
    {campaignModal && (
      <div className="modal-scrim" onMouseDown={(event) => { if (event.target === event.currentTarget) setCampaignModal(false) }}>
        <div className="modal-card campaign-dialog">
          <div className="modal-head">
            <div>
              <span className="eyebrow">CAMPAIGN BUILDER · STEP {campaignStep} OF 4</span>
              <h2>{campaignStep === 1 ? 'Name your campaign' : campaignStep === 2 ? 'Choose your audience' : campaignStep === 3 ? 'Choose a template' : 'Review campaign'}</h2>
            </div>
            <button className="icon-button" aria-label="Close" onClick={() => setCampaignModal(false)}><X size={18} /></button>
          </div>
          <div className="step-track">{[1, 2, 3, 4].map((step) => <span key={step} className={step <= campaignStep ? 'step-done' : ''} />)}</div>
          {campaignStep === 1 && <>
            <p className="modal-description">Give this campaign a name your team will recognize.</p>
            <label className="field-label">Campaign name<input autoFocus required value={campaignName} onChange={(event) => setCampaignName(event.target.value)} placeholder="e.g. December product launch" /></label>
            <div className="consent-note"><ShieldCheck size={16} /><span>{whatsappStatus?.connected ? `${whatsappStatus.verifiedName ?? 'WhatsApp Business'} ${whatsappStatus.displayPhoneNumber ?? ''}` : 'WhatsApp connection is required before any campaign can be sent.'}</span></div>
          </>}
          {campaignStep === 2 && <>
            <p className="modal-description">Choose a category or one contact group. Only contacts with recorded explicit opt-in are eligible.</p>
            <div className="audience-section-label">Categories</div>
            <div className="audience-choice">
              <label><input type="radio" name="campaign-audience" checked={!campaignCategory && !campaignGroupId} onChange={() => { setCampaignCategory(''); setCampaignGroupId('') }} /> All opted-in contacts <span>{contacts.filter((contact) => contact.optedIn && Boolean(contact.consentAt)).length} eligible</span></label>
              <label><input type="radio" name="campaign-audience" checked={campaignCategory === 'Lead' && !campaignGroupId} onChange={() => { setCampaignCategory('Lead'); setCampaignGroupId('') }} /> Leads <span>{contacts.filter((contact) => contact.optedIn && Boolean(contact.consentAt) && contact.category === 'Lead').length} eligible</span></label>
              <label><input type="radio" name="campaign-audience" checked={campaignCategory === 'Guest' && !campaignGroupId} onChange={() => { setCampaignCategory('Guest'); setCampaignGroupId('') }} /> Guests <span>{contacts.filter((contact) => contact.optedIn && Boolean(contact.consentAt) && contact.category === 'Guest').length} eligible</span></label>
              <label><input type="radio" name="campaign-audience" checked={campaignCategory === 'Customer' && !campaignGroupId} onChange={() => { setCampaignCategory('Customer'); setCampaignGroupId('') }} /> Customers <span>{contacts.filter((contact) => contact.optedIn && Boolean(contact.consentAt) && contact.category === 'Customer').length} eligible</span></label>
            </div>
            <div className="audience-groups-heading"><strong>Contact groups</strong><span>{contactGroups.length} saved</span></div>
            {contactGroups.length > 0 ? <div className="audience-choice audience-group-choice">
              {contactGroups.map((group) => (
                <label key={group.id}>
                  <input type="radio" name="campaign-audience" checked={campaignGroupId === group.id} onChange={() => { setCampaignGroupId(group.id); setCampaignCategory('') }} />
                  {group.name}
                  <span>{contacts.filter((contact) => contact.optedIn && Boolean(contact.consentAt) && contactGroupNames(contact, contactGroups).includes(group.name)).length} eligible</span>
                </label>
              ))}
            </div> : <div className="group-audience-empty">
              <Tag size={17} />
              <span><strong>No groups yet</strong><small>Import leads into a group, then select it here as your audience.</small></span>
              <Button onClick={openAudienceGroupImport}><Plus size={14} /> Import into group</Button>
            </div>}
            <div className="consent-note"><ShieldCheck size={16} /><span>Imported numbers remain opted out unless consent is captured separately.</span></div>
          </>}
          {campaignStep === 3 && <>
            <p className="modal-description">Only templates currently approved in WhatsApp Manager can be sent.</p>
            <label className="field-label">Approved template<select required value={campaignTemplate} onChange={(event) => setCampaignTemplate(event.target.value)}><option value="">Select a template</option>{templates.filter((template) => template.status.toUpperCase() === 'APPROVED').map((template) => <option key={`${template.name}-${template.language}`} value={template.name}>{template.name} · {template.language}</option>)}</select></label>
            <label className="field-label">Body parameters (one per line)<textarea rows={3} value={campaignParameters} onChange={(event) => setCampaignParameters(event.target.value)} placeholder={'{{name}}\\n{{city}}'} /><small>Personalize with {'{{name}}'}, {'{{city}}'}, or {'{{email}}'}.</small></label>
          </>}
          {campaignStep === 4 && <div className="review-box">
            <strong>{campaignName || 'Untitled campaign'}</strong>
            <p>{mode === 'supabase' ? campaignSchedule ? 'This campaign will start automatically after its scheduled time; the Vercel Hobby worker checks once per day, so delivery can be delayed.' : 'This is a draft. Sending requires an explicit action from the Campaigns list.' : 'This is a local draft; no messages can be sent from demo mode.'}</p>
            <div><span>Audience</span><strong>{contactGroups.find((group) => group.id === campaignGroupId)?.name ?? campaignCategory ?? 'All opted-in contacts'} · {campaignEligibleCount()} eligible contacts</strong></div>
            <div><span>Template</span><strong>{campaignTemplate || 'No template selected'}</strong></div>
            <div><span>WhatsApp status</span><strong className="status-draft">{whatsappStatus?.connected ? 'Connected' : 'Not connected'}</strong></div>
          </div>}
          {campaignStep === 4 && mode === 'supabase' && <label className="field-label campaign-schedule-field">Schedule sending (optional)
            <input type="datetime-local" min={new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 16)} value={campaignSchedule} onChange={(event) => setCampaignSchedule(event.target.value)} />
            <small>Due campaigns are checked daily around 04:00 UTC (Hobby timing may vary within the hour). Leave empty to save a draft.</small>
          </label>}
          <div className="modal-actions">
            <Button onClick={() => campaignStep === 1 ? setCampaignModal(false) : setCampaignStep(campaignStep - 1)}>{campaignStep === 1 ? 'Cancel' : <><ChevronLeft size={15} /> Back</>}</Button>
            {campaignStep < 4 ? <button className="action-button action-primary" onClick={() => { if (campaignStep === 1 && !campaignName.trim()) { toast('Enter a campaign name'); return } if (campaignStep === 3 && !campaignTemplate && mode === 'supabase') { toast('Select an approved WhatsApp template'); return } setCampaignStep(campaignStep + 1) }}>Continue <ArrowRight size={15} /></button> : <button className="action-button action-primary" onClick={saveCampaignDraft}>{campaignSchedule ? 'Schedule campaign' : 'Save as draft'}</button>}
          </div>
        </div>
      </div>
    )}
    {notice && <div className="toast-message"><Check size={15} /> {notice}</div>}
  </main>
}

function ConnectedOverview({ contacts, analytics, campaigns, messages, go }: { contacts: Contact[]; analytics: AnalyticsRecord | null; campaigns: CampaignRecord[]; messages: Record<string, Message[]>; go: (page: string) => void }) {
  const dailySent = analytics?.dailySent ?? Array.from({ length: 30 }, () => 0)
  const maxSent = Math.max(1, ...dailySent)
  const deliveryRate = analytics?.sent ? Math.round((analytics.delivered / analytics.sent) * 100) : 0
  const recentContacts = contacts.filter((contact) => (messages[contact.id ?? contact.name] ?? []).length > 0).slice(0, 4)
  const topCampaign = campaigns[0]
  return <>
    <div className="stats-grid">
      <StatCard label="Total contacts" value={`${analytics?.contacts ?? contacts.length}`} delta="Workspace" icon={Users} />
      <StatCard label="Total leads" value={`${analytics?.leads ?? contacts.filter((item) => item.category === 'Lead').length}`} delta="Workspace" icon={UserRoundPlus} accent="icon-violet" />
      <StatCard label="Opted-in contacts" value={`${analytics?.optedIn ?? contacts.filter((item) => item.optedIn).length}`} delta="Verified consent" icon={ShieldCheck} accent="icon-mint" />
      <StatCard label="Messages sent" value={`${analytics?.sent ?? 0}`} delta="Last 30 days" icon={Send} accent="icon-yellow" />
    </div>
    <div className="overview-grid">
      <article className="panel volume-panel"><div className="panel-heading"><div><h2>Message activity</h2><p>Outbound messages · last 30 days</p></div></div><div className="chart-summary"><strong>{analytics?.sent ?? 0}</strong><span>outbound messages</span></div><div className="chart-wrap"><div className="chart-y-labels"><span>Max</span><span /><span /><span /><span>0</span></div><div className="bar-chart" aria-label="Outbound message count over the last 30 days">{dailySent.map((count, index) => <span key={index} title={`${count} sent`} style={{ height: `${count === 0 ? 2 : Math.max(5, count / maxSent * 100)}%` }} className={index > 22 ? 'bar-current' : ''} />)}</div></div><div className="chart-x-labels"><span>30 days ago</span><span>21 days</span><span>14 days</span><span>7 days</span><span>Today</span></div></article>
      <article className="panel delivery-panel"><div className="panel-heading"><div><h2>Message delivery</h2><p>Confirmed by WhatsApp status webhooks</p></div></div><div className="delivery-visual"><div className="donut"><div><strong>{deliveryRate}%</strong><small>delivered</small></div></div></div><div className="legend-list"><div><i className="legend-delivered" /><span>Delivered</span><strong>{analytics?.delivered ?? 0}</strong></div><div><i className="legend-read" /><span>Read</span><strong>{analytics?.read ?? 0}</strong></div><div><i className="legend-failed" /><span>Failed</span><strong>{analytics?.failed ?? 0}</strong></div></div></article>
    </div>
    <div className="section-title-row"><div><h2>Recent conversations</h2><p>Contacts with saved WhatsApp message history</p></div><button className="text-link" onClick={() => go('WhatsApp Chats')}>Open inbox <ArrowRight size={14} /></button></div>
    <div className="panel recent-panel"><div className="table-head conversation-head"><span>CONTACT</span><span>LAST MESSAGE</span><span>PHONE</span><span>STATUS</span><span /></div>{recentContacts.length ? recentContacts.map((contact) => {
      const lastMessage = messages[contact.id ?? contact.name]?.at(-1)
      return <button key={contact.id ?? contact.name} className="conversation-row" onClick={() => go('WhatsApp Chats')}><span className="contact-identity"><Avatar contact={contact} small /><span><strong>{contact.name}</strong><small>{contact.phone}</small></span></span><span className="last-message">{lastMessage?.text ?? 'No message yet'}</span><span className="assignee">{contact.phone}</span><span className={`status-chip ${contact.optedIn ? 'status-customer' : 'status-lead'}`}>{contact.optedIn ? 'Opted in' : 'No opt-in'}</span><ChevronRight size={15} className="row-chevron" /></button>
    }) : <div className="empty-state"><MessageCircle size={22} /><strong>No saved conversations yet</strong><span>Messages received by your WhatsApp webhook will appear here.</span></div>}</div>
    <div className="lower-grid"><article className="panel campaign-card"><div className="panel-heading"><div><h2>Campaign activity</h2><p>Latest saved campaign</p></div><Megaphone size={18} className="panel-muted-icon" /></div>{topCampaign ? <div className="campaign-feature"><div className="campaign-badge"><Megaphone size={16} /></div><div><strong>{topCampaign.name}</strong><small>{new Date(topCampaign.created_at).toLocaleDateString()} · {topCampaign.template_name ?? 'No template'}</small></div><span className={`campaign-complete ${topCampaign.status}`}>{topCampaign.status}</span></div> : <div className="empty-state"><strong>No campaigns created</strong><span>Use Create campaign to save a compliant draft.</span></div>}<div className="mini-metrics"><div><span>Sent</span><strong>{topCampaign?.sent_count ?? 0}</strong></div><div><span>Eligible</span><strong>{topCampaign?.total_recipients ?? 0}</strong></div><div><span>Failed</span><strong>{topCampaign?.failed_count ?? 0}</strong></div></div></article><article className="panel tasks-card"><div className="panel-heading"><div><h2>Workspace health</h2><p>Live setup checks</p></div></div><button className="task-row" onClick={() => go('Integration')}><span className="task-indicator task-violet" /><span><strong>WhatsApp connection</strong><small>Check credentials and phone number</small></span><ChevronRight size={15} /></button><button className="task-row" onClick={() => go('Templates')}><span className="task-indicator task-yellow" /><span><strong>Approved templates</strong><small>Sync template status from Meta</small></span><ChevronRight size={15} /></button><button className="task-row" onClick={() => go('Contacts')}><span className="task-indicator task-green" /><span><strong>Consent records</strong><small>{analytics?.optedIn ?? 0} opted-in contacts</small></span><ChevronRight size={15} /></button></article></div>
  </>
}

function GroupsPage({ contacts, groups, onImport, onOpenContacts, onCreateCampaign, onDeleteGroup }: { contacts: Contact[]; groups: ContactGroup[]; onImport: () => void; onOpenContacts: (group: ContactGroup) => void; onCreateCampaign: (group: ContactGroup) => void; onDeleteGroup: (group: ContactGroup) => void }) {
  const [query, setQuery] = useState('')
  const filtered = groups.filter((group) => group.name.toLowerCase().includes(query.toLowerCase()))
  return <>
    <div className="group-page-toolbar">
      <div className="search-field"><Search size={16} /><input aria-label="Search groups" placeholder="Search groups..." value={query} onChange={(event) => setQuery(event.target.value)} /></div>
      <Button kind="primary" onClick={onImport}><Plus size={15} /> Create or import group</Button>
    </div>
    {filtered.length ? <div className="groups-grid">
      {filtered.map((group) => {
        const members = contacts.filter((contact) => contact.id
          ? group.contactIds.includes(contact.id)
          : contactGroupNames(contact, [group]).includes(group.name))
        const optedIn = members.filter((contact) => contact.optedIn).length
        return <article className="panel group-card" key={group.id}>
          <div className="group-card-top"><span className="group-card-icon"><Tag size={17} /></span><span className={`group-card-status ${members.length ? '' : 'empty'}`}>{members.length ? 'Active' : 'Empty'}</span></div>
          <h2>{group.name}</h2>
          <div className="group-card-metrics"><div><strong>{members.length}</strong><small>Total contacts</small></div><div><strong>{optedIn}</strong><small>Opted in</small></div></div>
          <div className="group-card-actions">
            <button type="button" onClick={() => onOpenContacts(group)}>View contacts</button>
            <button type="button" onClick={() => onCreateCampaign(group)}>Create campaign</button>
            <button type="button" className="group-card-delete" aria-label={`Delete ${group.name} and all contacts`} onClick={() => onDeleteGroup(group)}><Trash2 size={14} /></button>
          </div>
        </article>
      })}
    </div> : <div className="panel empty-state"><Tag size={24} /><strong>{groups.length ? 'No matching groups' : 'No contact groups yet'}</strong><span>{groups.length ? 'Try a different group name.' : 'Import leads and choose a group to create your first group.'}</span><Button kind="primary" onClick={onImport}><CloudUpload size={15} /> Import leads</Button></div>}
  </>
}

function ConnectedContactsPage({ contacts, groups, allCount, leads, guests, search, setSearch, filter, setFilter, onConvert, onConsent, onAdd, onImport, selectedIds, onToggleSelected, onDeleteSelected, onDeleteGroup }: { contacts: Contact[]; groups: ContactGroup[]; allCount: number; leads: number; guests: number; search: string; setSearch: (value: string) => void; filter: string; setFilter: (value: string) => void; onConvert: (contact: Contact) => void; onConsent: (contact: Contact, optedIn: boolean) => void; onAdd: () => void; onImport: () => void; selectedIds: string[]; onToggleSelected: (contact: Contact) => void; onDeleteSelected: () => void; onDeleteGroup: (group: ContactGroup) => void }) {
  return <>
    <div className="contact-kpis"><button onClick={() => setFilter('All')} className="contact-kpi"><span>All contacts</span><strong>{allCount}</strong></button><button onClick={() => setFilter('Lead')} className="contact-kpi"><span>Leads</span><strong>{leads}</strong></button><button onClick={() => setFilter('Guest')} className="contact-kpi"><span>Guests</span><strong>{guests}</strong></button><button onClick={() => setFilter('Customer')} className="contact-kpi"><span>Customers</span><strong>{allCount - leads - guests}</strong></button></div>
    {groups.length > 0 && <div className="group-management"><div><strong>Groups</strong><small>Select a group, then delete all contacts sent to it.</small></div>{groups.map((group) => <span className="group-management-item" key={group.id}><span>{group.name}<small>{group.contactIds.length} contacts</small></span><button type="button" aria-label={`Delete all contacts in ${group.name}`} onClick={() => onDeleteGroup(group)}><Trash2 size={13} /></button></span>)}</div>}
    <div className="panel contact-table-panel">
      <div className="table-toolbar">
        <div className="search-field"><Search size={16} /><input aria-label="Search contacts" placeholder="Search contacts or groups..." value={search} onChange={(event) => setSearch(event.target.value)} /></div>
        <div className="toolbar-actions"><select aria-label="Filter contacts" value={filter} onChange={(event) => setFilter(event.target.value)}><option>All</option><option>Lead</option><option>Guest</option><option>Customer</option></select>{selectedIds.length > 0 && <Button kind="quiet" onClick={onDeleteSelected}><Trash2 size={15} /> Delete {selectedIds.length}</Button>}<Button onClick={onImport}><CloudUpload size={15} /> Import CSV</Button><Button kind="primary" onClick={onAdd}><Plus size={15} /> Add contact</Button></div>
      </div>
      <div className="table-scroll">
        <div className="table-head contacts-head"><span /><span>CONTACT</span><span>CATEGORY</span><span>STATUS</span><span>LOCATION</span><span>OPT-IN</span><span /></div>
        {contacts.length ? contacts.map((contact) => <div className="contacts-row" key={contact.id ?? contact.phone}>
          <span><input type="checkbox" aria-label={`Select ${contact.name}`} checked={selectedIds.includes(contact.id ?? contact.phone)} onChange={() => onToggleSelected(contact)} /></span>
          <span className="contact-identity"><Avatar contact={contact} small /><span><strong>{contact.name}</strong><small>{contact.phone}</small><ContactGroupBadges contact={contact} groups={groups} /></span></span>
          <span><span className={`status-chip ${contact.category === 'Lead' ? 'status-lead' : contact.category === 'Guest' ? 'status-guest' : 'status-customer'}`}>{contact.category}</span></span>
          <span className="contact-status">{contact.status}</span>
          <span className="contact-status">{contact.city}</span>
          <button className={contact.optedIn ? 'opted-in' : 'opted-out'} onClick={() => onConsent(contact, !contact.optedIn)} aria-label={`${contact.optedIn ? 'Revoke' : 'Record'} consent for ${contact.name}`}>{contact.optedIn ? <><Check size={13} /> Opted in</> : <><X size={13} /> Opted out</>}</button>
          <span><button className="row-action" aria-label={contact.category === 'Customer' ? `Consent for ${contact.name}` : `Convert ${contact.name} to customer`} onClick={() => contact.category === 'Customer' ? onConsent(contact, !contact.optedIn) : onConvert(contact)}><MoreHorizontal size={18} /></button></span>
        </div>) : <div className="empty-state"><Search size={22} /><strong>{allCount ? 'No contacts match your search' : 'No contacts yet'}</strong><span>Add a contact or import your CSV to get started.</span></div>}
      </div>
      <div className="table-pagination"><span>Showing <strong>{contacts.length}</strong> of <strong>{allCount}</strong> contacts</span></div>
    </div>
    <div className="import-tip"><div className="tip-icon"><ShieldCheck size={17} /></div><div><strong>Consent is not inferred</strong><span>Imported contacts remain opted out. Record consent only after a genuine WhatsApp opt-in.</span></div><button onClick={onImport}>Import contacts <ArrowRight size={14} /></button></div>
  </>
}

function ConnectedInboxPage({ contacts, activeChat, setActiveChat, messages, allMessages, draft, setDraft, onSend, current }: { contacts: Contact[]; activeChat: string; setActiveChat: (key: string) => void; messages: Message[]; allMessages: Record<string, Message[]>; draft: string; setDraft: (value: string) => void; onSend: (event: FormEvent<HTMLFormElement>) => void; current: Contact }) {
  const [query, setQuery] = useState('')
  const filtered = contacts.filter((contact) => `${contact.name} ${contact.phone}`.toLowerCase().includes(query.toLowerCase()))
  const inboundTimes = messages.filter((message) => message.from === 'them').map((message) => Date.parse(message.createdAt ?? '')).filter(Number.isFinite)
  const lastInboundAt = Math.max(0, ...inboundTimes)
  const hasInbound = lastInboundAt > 0 && Date.now() - lastInboundAt <= 24 * 60 * 60 * 1000
  return <div className="inbox-workspace">
    <aside className="inbox-list">
      <div className="inbox-list-top"><div><h2>Conversations</h2><span>{contacts.length} contacts</span></div></div>
      <div className="inbox-search"><Search size={15} /><input placeholder="Search contacts" aria-label="Search contacts" value={query} onChange={(event) => setQuery(event.target.value)} /></div>
      <div className="chat-list">{filtered.map((contact) => {
        const key = contact.id ?? contact.name
        const last = allMessages[key]?.at(-1)
        return <button key={key} className={`chat-preview ${activeChat === key ? 'chat-selected' : ''}`} onClick={() => setActiveChat(key)}>
          <span className="avatar-wrap"><Avatar contact={contact} /></span>
          <span className="chat-preview-copy"><span className="chat-name-line"><strong>{contact.name}</strong><small>{last?.time ?? ''}</small></span><span className="chat-message-line">{last?.text ?? 'No messages yet'}</span><span className={`chat-category ${contact.category.toLowerCase()}`}>{contact.category}</span></span>
        </button>
      })}</div>
      <div className="inbox-list-footer"><span className="demo-small-dot" /> Supabase conversation history</div>
    </aside>
    <section className="chat-panel">
      <div className="chat-header"><Avatar contact={current} /><div className="chat-header-copy"><strong>{current.name}</strong><span>{current.phone} · {current.category}</span></div></div>
      {current.handoffRequestedAt
        ? <div className="handoff-alert"><Users size={15} /><span><strong>Human follow-up requested.</strong> Bot replies are paused for this conversation until an agent sends a reply.</span></div>
        : <div className="demo-chat-banner"><span><i /> {hasInbound ? '24-HOUR REPLY WINDOW' : 'NO RECENT INBOUND MESSAGE'}</span><span>{hasInbound ? 'Free-form replies allowed' : 'Template required to start a conversation'}</span></div>}
      <div className="message-history">{messages.length ? messages.map((message, index) => <div key={message.id ?? `${activeChat}-${index}`} className={`message-row ${message.from === 'me' ? 'message-outgoing' : ''}`}>{message.from === 'them' && <Avatar contact={current} small />}<div className="message-bubble"><p>{message.text}</p><span>{message.time} {message.from === 'me' && <CheckCheck size={13} />}</span></div></div>) : <div className="empty-state"><MessageCircle size={22} /><strong>No messages in this conversation</strong><span>Inbound messages appear after the Meta webhook is configured.</span></div>}</div>
      <form className="composer" onSubmit={onSend}><textarea aria-label="Write a reply" placeholder={hasInbound ? 'Write a reply within the 24-hour window...' : 'A recent inbound message is required'} rows={1} value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) { event.preventDefault(); event.currentTarget.form?.requestSubmit() } }} /><button className="send-button" aria-label="Send WhatsApp reply" type="submit" disabled={!draft.trim()}><Send size={16} /></button><span className="composer-hint">WhatsApp policy checks apply on send</span></form>
    </section>
    <aside className="contact-detail">
      <div className="detail-title"><strong>Contact details</strong></div>
      <div className="detail-profile"><Avatar contact={current} /><strong>{current.name}</strong><span>{current.phone}</span><span className={`status-chip ${current.category === 'Lead' ? 'status-lead' : current.category === 'Guest' ? 'status-guest' : 'status-customer'}`}>{current.category}</span></div>
      <div className="detail-section"><span className="detail-label">CONTACT INFORMATION</span><div><small>Email</small><strong>{current.email ?? 'Not provided'}</strong></div><div><small>City</small><strong>{current.city}</strong></div><div><small>Source</small><strong>{current.source}</strong></div><div><small>WhatsApp opt-in</small><strong className={current.optedIn ? 'opted-in' : 'opted-out'}>{current.optedIn ? `Confirmed · ${current.consentSource ?? 'source recorded'}` : 'Not confirmed'}</strong></div></div>
    </aside>
  </div>
}

function ConnectedCampaignsPage({ campaigns, groups, onCreate, onSend }: { campaigns: CampaignRecord[]; groups: ContactGroup[]; onCreate: () => void; onSend: (id: string) => void }) {
  const active = campaigns.filter((campaign) => ['sending', 'scheduled'].includes(campaign.status)).length
  const scheduled = campaigns.filter((campaign) => campaign.status === 'scheduled').length
  const completed = campaigns.filter((campaign) => campaign.status === 'completed').length
  return <>
    <div className="stats-grid campaign-stats"><StatCard label="Total campaigns" value={`${campaigns.length}`} delta="Saved" icon={Megaphone} /><StatCard label="Active" value={`${active}`} delta="Sending or scheduled" icon={Activity} accent="icon-violet" /><StatCard label="Scheduled" value={`${scheduled}`} delta="Requires worker" icon={CalendarDays} accent="icon-yellow" /><StatCard label="Completed" value={`${completed}`} delta="Finished" icon={CheckCheck} accent="icon-mint" /></div>
    <div className="panel campaign-list-panel">
      <div className="table-toolbar"><div><h2>Campaigns</h2><p>Draft, review, and explicitly send compliant batches</p></div><div className="toolbar-actions"><Button kind="primary" onClick={onCreate}><Plus size={15} /> Create campaign</Button></div></div>
      <div className="campaign-table-head"><span>CAMPAIGN</span><span>TEMPLATE</span><span>RECIPIENTS</span><span>SENT / FAILED</span><span>STATUS</span><span>ACTION</span></div>
      {campaigns.length ? campaigns.map((campaign) => {
        const groupName = groups.find((group) => group.id === campaign.audience_group_id)?.name
        const audience = groupName ?? campaign.audience_category ?? 'All opted-in contacts'
        return <div className="campaign-row" key={campaign.id}>
          <span className="campaign-name"><i><Megaphone size={16} /></i><span className="campaign-name-copy"><strong>{campaign.name}</strong><small>Audience: {audience}</small></span></span>
          <span>{campaign.template_name ?? 'Draft only'}</span>
          <span>{campaign.total_recipients}</span>
          <span>{campaign.sent_count} / {campaign.failed_count}</span>
          <span><span className={`campaign-status ${campaign.status}`}>{campaign.status}</span></span>
          <span>{['draft', 'scheduled', 'sending', 'failed'].includes(campaign.status) ? <Button kind="primary" onClick={() => onSend(campaign.id)} disabled={!campaign.template_name}>{campaign.status === 'scheduled' ? 'Send now' : 'Send next batch'}</Button> : '—'}</span>
        </div>
      }) : <div className="empty-state"><Megaphone size={22} /><strong>No campaigns saved</strong><span>Campaigns require explicit consent and approved templates to send.</span></div>}
    </div>
    <div className="policy-callout"><ShieldCheck size={18} /><span><strong>Consent comes first.</strong> Each campaign includes up to 500 opted-in contacts; each explicit send processes at most 10. The server verifies consent and template approval again before dispatch.</span></div>
  </>
}

function ConnectedScheduledPage({ campaigns }: { campaigns: CampaignRecord[] }) {
  return <div className="panel placeholder-panel"><div className="placeholder-icon"><CalendarDays size={22} /></div><h2>Scheduled campaigns</h2><p>Due campaigns are checked daily around 04:00 UTC on Vercel Hobby. Missed schedules catch up on the next run; timing can vary within the hour.</p>{campaigns.length ? campaigns.map((campaign) => <div className="scheduled-item" key={campaign.id}><span className="scheduled-date"><CalendarDays size={18} /></span><span><strong>{campaign.name}</strong><small>{campaign.scheduled_at ? new Date(campaign.scheduled_at).toLocaleString() : 'No send time set'}</small></span><span className="campaign-status scheduled">Scheduled</span></div>) : <div className="empty-state"><strong>No scheduled campaigns</strong><span>Create a campaign and set a future send time to schedule delivery.</span></div>}</div>
}

function ConnectedTemplatesPage({ templates, onSync, onCreate }: { templates: TemplateRecord[]; onSync: () => void; onCreate: () => void }) {
  const bodyText = (template: TemplateRecord) => {
    for (const component of template.components) {
      if (typeof component === 'object' && component !== null && 'type' in component && 'text' in component && component.type === 'BODY' && typeof component.text === 'string') return component.text
    }
    return 'Body preview is unavailable.'
  }
  return <><div className="template-tabs"><span className="template-tab-active">Meta templates <span>{templates.length}</span></span><Button onClick={onSync}><Activity size={15} /> Sync from Meta</Button><Button kind="primary" onClick={onCreate}><Plus size={15} /> Create template</Button></div>{templates.length ? <div className="template-grid">{templates.map((template) => <article className="panel template-card" key={`${template.name}-${template.language}`}><div className="template-card-top"><span>{template.category}</span><span className={`template-status ${template.status.toLowerCase()}`}><i />{template.status}</span></div><h3>{template.name}</h3><p>{bodyText(template)}</p><div className="template-card-footer"><span>{template.language}</span></div></article>)}</div> : <div className="empty-state"><FileText size={22} /><strong>No templates synced</strong><span>Connect Meta Cloud API, then sync approved and pending templates.</span></div>}<div className="policy-callout"><ShieldCheck size={18} /><span>Template approval happens in WhatsApp Manager. Only Meta-approved templates can start business-initiated conversations.</span></div></>
}

function ConnectedMediaPage({ assets, onUpload, onDelete }: { assets: MediaRecord[]; onUpload: (file?: File) => void; onDelete: (asset: MediaRecord) => void }) {
  const [query, setQuery] = useState('')
  const files = assets.filter((asset) => asset.name.toLowerCase().includes(query.toLowerCase()))
  return <><div className="media-toolbar"><div className="search-field"><Search size={16} /><input placeholder="Search media..." aria-label="Search media" value={query} onChange={(event) => setQuery(event.target.value)} /></div><label className="action-button action-secondary"><CloudUpload size={15} /> Upload files<input type="file" accept="image/*,video/*,application/pdf" hidden onChange={(event) => { void onUpload(event.target.files?.[0]); event.currentTarget.value = '' }} /></label></div>{files.length ? <div className="media-grid">{files.map((asset) => <article className="panel media-card" key={asset.id}><div className={`media-preview ${asset.mime_type.startsWith('image/') ? 'media-lilac' : asset.mime_type.startsWith('video/') ? 'media-blue' : 'media-peach'}`}>{asset.url && asset.mime_type.startsWith('image/') ? <img src={asset.url} alt={asset.name} /> : asset.mime_type.startsWith('video/') ? <Video size={32} /> : <FileText size={32} />}</div><div className="media-info"><span><strong>{asset.name}</strong><small>{asset.mime_type} · {(asset.size_bytes / 1048576).toFixed(2)} MB</small></span><button aria-label={`Delete ${asset.name}`} onClick={() => onDelete(asset)}><X size={17} /></button></div></article>)}</div> : <div className="empty-state"><Image size={22} /><strong>No media assets found</strong><span>Upload JPG, PNG, MP4, or PDF files into your private workspace library.</span></div>}<label className="upload-dropzone"><CloudUpload size={23} /><strong>Upload media to your library</strong><span>Choose an image, video, or PDF · maximum size follows your configured limit<input type="file" accept="image/*,video/*,application/pdf" hidden onChange={(event) => { void onUpload(event.target.files?.[0]); event.currentTarget.value = '' }} /></span></label></>
}

function ConnectedAnalyticsPage({ analytics }: { analytics: AnalyticsRecord | null }) {
  const data = analytics ?? { contacts: 0, leads: 0, guests: 0, optedIn: 0, sent: 0, delivered: 0, read: 0, failed: 0, dailySent: Array.from({ length: 30 }, () => 0) }
  const maxSent = Math.max(1, ...data.dailySent)
  const rate = (value: number) => data.sent ? `${((value / data.sent) * 100).toFixed(1)}%` : '—'
  return <><div className="stats-grid"><StatCard label="Messages sent" value={`${data.sent}`} delta="Last 30 days" icon={Send} /><StatCard label="Delivered" value={`${data.delivered}`} delta={rate(data.delivered)} icon={Check} accent="icon-mint" /><StatCard label="Read" value={`${data.read}`} delta={rate(data.read)} icon={MessageCircle} accent="icon-violet" /><StatCard label="Failed" value={`${data.failed}`} delta={rate(data.failed)} icon={ArrowDownRight} accent="icon-yellow" /></div><div className="panel analytics-panel"><div className="panel-heading"><div><h2>Message volume</h2><p>Outbound message records · last 30 days</p></div></div><div className="large-bars">{data.dailySent.map((count, index) => <div key={index} title={`${count} sent`}><span style={{ height: `${count === 0 ? 2 : Math.max(5, count / maxSent * 100)}%` }} /><small>{index % 5 === 0 ? `${30 - index}d` : ''}</small></div>)}</div></div><article className="panel analytics-summary"><div><span>Delivery rate</span><strong>{rate(data.delivered)}</strong><small>{data.delivered} delivered out of {data.sent} sent</small></div><div><span>Read rate</span><strong>{rate(data.read)}</strong><small>{data.read} read out of {data.sent} sent</small></div><div><span>Failure rate</span><strong>{rate(data.failed)}</strong><small>{data.failed} failed delivery attempts</small></div></article><div className="policy-callout"><Activity size={18} /><span>Metrics come from saved outbound messages and WhatsApp status webhooks. Counts do not include Meta-side analytics unavailable to this workspace.</span><button className="export-link" onClick={() => { const rows = [['Metric', 'Value'], ['Messages sent', `${data.sent}`], ['Delivered', `${data.delivered}`], ['Read', `${data.read}`], ['Failed', `${data.failed}`]]; const link = document.createElement('a'); link.href = URL.createObjectURL(new Blob([rows.map((row) => row.join(',')).join('\\n')], { type: 'text/csv' })); link.download = 'spido-analytics.csv'; link.click(); URL.revokeObjectURL(link.href) }}><Download size={14} /> Export CSV</button></div></>
}

function ConnectedTeamPage() {
  return <><div className="team-banner"><div className="team-banner-icon"><Users size={19} /></div><div><strong>Single-owner workspace</strong><span>Authenticated Supabase account · owner-only access</span></div></div><div className="panel team-panel"><div className="team-row"><span className="contact-identity"><span className="avatar avatar-small avatar-lilac">OW</span><span><strong>Workspace owner</strong><small>Current authenticated Supabase user</small></span></span><span className="role-chip">Owner</span><span>—</span><span>—</span><span className="team-active"><i /> Active</span></div></div><div className="policy-callout"><ShieldCheck size={18} /><span>Multi-user invites and role management are not enabled in the selected single-owner account model. Do not share the owner login.</span></div></>
}

function ConnectedIntegrationPage({ status, onRefresh }: { status: { connected: boolean; configured: boolean; displayPhoneNumber?: string; verifiedName?: string; webhookUrl?: string; webhookReady?: boolean; error?: string } | null; onRefresh: () => void }) {
  const connected = status?.connected === true
  return <div className="integration-layout"><div className="integration-main"><div className="panel integration-card"><div className="integration-brand"><div className="wa-mark"><MessageCircle size={23} /></div><div><h2>WhatsApp Business Platform</h2><p>Meta Cloud API · server-side credentials</p></div><span className="connection-badge"><i /> {connected ? 'Connected' : status?.configured ? 'Configuration error' : 'Not configured'}</span></div><div className="integration-divider" /><p className="integration-copy">{connected ? `${status?.verifiedName ?? 'WhatsApp Business'} · ${status?.displayPhoneNumber ?? ''}` : 'Configure Meta credentials as server-only environment variables, then test the connection here.'}</p>{status?.error && <div className="backend-error" role="alert">{status.error}</div>}<div className="connect-empty"><ShieldCheck size={17} /><span>Credentials are never entered into or exposed by the browser. Configure them in .env.local for development or your deployment provider’s secret settings.</span></div><div className="integration-actions"><Button onClick={onRefresh}><Activity size={15} /> Test connection</Button></div></div><div className="panel webhook-card"><div className="panel-heading"><div><h2>Webhook configuration</h2><p>Receive messages and delivery updates</p></div><span className="connection-badge"><i /> {connected ? status?.webhookReady ? 'HTTPS URL set' : 'Public HTTPS required' : 'Inactive'}</span></div><div className="webhook-row"><span>Webhook URL</span><code className="font-mono">{status?.webhookUrl ?? 'Set NEXT_PUBLIC_APP_URL in deployment settings'}</code></div><div className="webhook-row"><span>Verification status</span><strong>{!connected ? 'Awaiting valid connection' : status.webhookReady ? 'Register this URL and verify token in Meta Developer Console' : 'Localhost is not reachable by Meta; deploy to a public HTTPS URL'}</strong></div><div className="webhook-row"><span>Webhook subscriptions</span><strong>messages, message_template_status_update</strong></div></div></div><aside className="integration-aside"><div className="setup-note"><div className="setup-note-icon"><ShieldCheck size={18} /></div><strong>Server-side secrets</strong><p>Never use NEXT_PUBLIC_ for Meta access tokens, app secrets, or Supabase service role keys.</p></div><div className="setup-note"><div className="setup-note-icon yellow-note"><CircleHelp size={18} /></div><strong>Required setup</strong><ul><li>Supabase SQL schema and Auth user</li><li>Meta Cloud API phone number ID</li><li>Long-lived system-user access token</li><li>Webhook URL and verification token</li></ul></div></aside></div>
}

function ConnectedSettingsPage({ settings, onSave }: { settings: SettingsRecord; onSave: (settings: SettingsRecord) => void }) {
  const [draft, setDraft] = useState(settings)
  useEffect(() => setDraft(settings), [settings])
  return <div className="settings-layout"><aside className="panel settings-nav"><button className="settings-nav-active" type="button">Workspace profile</button></aside><div className="panel settings-main"><form onSubmit={(event) => { event.preventDefault(); onSave(draft) }}><div className="settings-section"><h2>Workspace profile</h2><p>Stored in your authenticated Supabase workspace.</p><div className="settings-form"><label className="field-label">Workspace name<input required maxLength={120} value={draft.workspace_name} onChange={(event) => setDraft({ ...draft, workspace_name: event.target.value })} /></label><label className="field-label">Workspace URL<div className="domain-input"><span>spido.app/</span><input required pattern="[a-z0-9-]+" value={draft.workspace_slug} onChange={(event) => setDraft({ ...draft, workspace_slug: event.target.value })} /></div></label><label className="field-label">Business description<textarea rows={3} maxLength={500} value={draft.business_description} onChange={(event) => setDraft({ ...draft, business_description: event.target.value })} /></label><label className="field-label">Timezone<input required value={draft.timezone} onChange={(event) => setDraft({ ...draft, timezone: event.target.value })} /></label></div><div className="consent-note"><ShieldCheck size={16} /><span>Consent and opt-out are managed on the Contacts page. Export delivery data from Analytics.</span></div><div className="settings-save"><Button type="submit" kind="primary">Save changes</Button></div></div></form></div></div>
}

function Overview({ contacts, leads, guests, go }: { contacts: Contact[]; leads: number; guests: number; go: (page: string) => void }) {
  const bars = [34, 48, 40, 63, 52, 75, 58, 84, 70, 92, 76, 62, 88, 74, 97, 80, 68, 87, 72, 94, 82, 70, 90, 76, 100, 82, 67, 89, 75, 93]
  return <><div className="stats-grid"><StatCard label="Total contacts" value={`${contacts.length.toLocaleString()}`} delta="12.8%" icon={Users} /><StatCard label="Total leads" value={`${leads}`} delta="8.2%" icon={UserRoundPlus} accent="icon-violet" /><StatCard label="Total guests" value={`${guests}`} delta="4.6%" icon={ContactRound} accent="icon-yellow" /><StatCard label="Opted-in contacts" value={`${contacts.filter((c) => c.optedIn).length}`} delta="6.4%" icon={ShieldCheck} accent="icon-mint" /></div><div className="overview-grid"><article className="panel volume-panel"><div className="panel-heading"><div><h2>Message activity</h2><p>Volume over the last 30 days</p></div><button className="select-small">All messages <ChevronDown size={13} /></button></div><div className="chart-summary"><strong>8,492</strong><span className="delta"><ArrowUpRight size={13} /> 18.6%</span><span>compared to previous period</span></div><div className="chart-wrap"><div className="chart-y-labels"><span>1,000</span><span>750</span><span>500</span><span>250</span><span>0</span></div><div className="bar-chart" aria-label="Message activity chart over the last 30 days">{bars.map((height, index) => <span key={index} style={{ height: `${height}%` }} className={index > 22 ? 'bar-current' : ''} />)}</div></div><div className="chart-x-labels"><span>Nov 17</span><span>Nov 24</span><span>Dec 1</span><span>Dec 8</span><span>Dec 16</span></div></article><article className="panel delivery-panel"><div className="panel-heading"><div><h2>Message delivery</h2><p>Campaign performance</p></div><button className="more-button" aria-label="More delivery options"><MoreHorizontal size={19} /></button></div><div className="delivery-visual"><div className="donut"><div><strong>94.2%</strong><small>delivered</small></div></div></div><div className="legend-list"><div><i className="legend-delivered" /><span>Delivered</span><strong>7,998</strong></div><div><i className="legend-read" /><span>Read</span><strong>6,381</strong></div><div><i className="legend-failed" /><span>Failed</span><strong>494</strong></div></div></article></div><div className="section-title-row"><div><h2>Recent conversations</h2><p>A snapshot of the latest activity</p></div><button className="text-link" onClick={() => go('WhatsApp Chats')}>Open inbox <ArrowRight size={14} /></button></div><div className="panel recent-panel"><div className="table-head conversation-head"><span>CONTACT</span><span>LAST MESSAGE</span><span>ASSIGNED TO</span><span>STATUS</span><span /></div>{contacts.slice(0, 4).map((contact, index) => <button key={contact.name} className="conversation-row" onClick={() => go('WhatsApp Chats')}><span className="contact-identity"><Avatar contact={contact} small /><span><strong>{contact.name}</strong><small>{contact.phone}</small></span></span><span className="last-message">{['Do you have the blue color in stock?', 'Thanks for reaching out! I would love…', 'The order arrived safely, thank you!', 'Can I book a time for this weekend?'][index]}</span><span className="assignee"><i className={`tiny-avatar tiny-${index}`}>{['AM', 'PS', 'JR', 'AM'][index]}</i>{['Alex Morgan', 'Priya S.', 'Jordan Reed', 'Alex Morgan'][index]}</span><span className={`status-chip ${contact.category === 'Lead' ? 'status-lead' : contact.category === 'Guest' ? 'status-guest' : 'status-customer'}`}>{contact.category}</span><ChevronRight size={15} className="row-chevron" /></button>)}</div><div className="lower-grid"><article className="panel campaign-card"><div className="panel-heading"><div><h2>Campaign performance</h2><p>Your top campaign this month</p></div><Megaphone size={18} className="panel-muted-icon" /></div><div className="campaign-feature"><div className="campaign-badge"><Sparkles size={16} /></div><div><strong>December early access</strong><small>Sent Dec 12 · Marketing</small></div><span className="campaign-complete">Completed</span></div><div className="mini-metrics"><div><span>Delivered</span><strong>2,384 <small>96.1%</small></strong></div><div><span>Read</span><strong>1,792 <small>75.2%</small></strong></div><div><span>Replies</span><strong>318 <small>13.3%</small></strong></div></div></article><article className="panel tasks-card"><div className="panel-heading"><div><h2>Needs attention</h2><p>Keep your follow-ups on track</p></div><span className="attention-count">3</span></div><button className="task-row" onClick={() => go('WhatsApp Chats')}><span className="task-indicator task-violet" /><span><strong>Follow up with interested leads</strong><small>5 conversations · Today</small></span><ChevronRight size={15} /></button><button className="task-row" onClick={() => go('Templates')}><span className="task-indicator task-yellow" /><span><strong>Review pending templates</strong><small>2 templates · Needs approval</small></span><ChevronRight size={15} /></button><button className="task-row" onClick={() => go('Contacts')}><span className="task-indicator task-green" /><span><strong>Complete contact profiles</strong><small>8 contacts · Missing details</small></span><ChevronRight size={15} /></button></article></div></>
}

function ContactGroupBadges({ contact, groups }: { contact: Contact; groups: ContactGroup[] }) {
  const names = contactGroupNames(contact, groups)
  return names.length ? <small className="contact-group-label">Groups: {names.join(', ')}</small> : null
}

function ContactsPage({ contacts, groups, allCount, leads, guests, search, setSearch, filter, setFilter, onConvert, onAdd, onImport, selectedIds, onToggleSelected, onDeleteSelected, onDeleteGroup }: { contacts: Contact[]; groups: ContactGroup[]; allCount: number; leads: number; guests: number; search: string; setSearch: (value: string) => void; filter: string; setFilter: (value: string) => void; onConvert: (contact: Contact) => void; onAdd: () => void; onImport: () => void; selectedIds: string[]; onToggleSelected: (contact: Contact) => void; onDeleteSelected: () => void; onDeleteGroup: (group: ContactGroup) => void }) {
  return <>
    <div className="contact-kpis">
      <button onClick={() => setFilter('All')} className="contact-kpi"><span>All contacts</span><strong>{allCount}</strong></button>
      <button onClick={() => setFilter('Lead')} className="contact-kpi"><span>Leads</span><strong>{leads}</strong></button>
      <button onClick={() => setFilter('Guest')} className="contact-kpi"><span>Guests</span><strong>{guests}</strong></button>
      <button onClick={() => setFilter('Customer')} className="contact-kpi"><span>Customers</span><strong>{allCount - leads - guests}</strong></button>
    </div>
    {groups.length > 0 && <div className="group-management"><div><strong>Groups</strong><small>Bulk-delete contacts by group.</small></div>{groups.map((group) => <span className="group-management-item" key={group.id}><span>{group.name}<small>{contacts.filter((contact) => contactGroupNames(contact, groups).includes(group.name)).length} contacts</small></span><button type="button" aria-label={`Delete all contacts in ${group.name}`} onClick={() => onDeleteGroup(group)}><Trash2 size={13} /></button></span>)}</div>}
    <div className="panel contact-table-panel">
      <div className="table-toolbar">
        <div className="search-field"><Search size={16} /><input aria-label="Search contacts" placeholder="Search contacts or groups..." value={search} onChange={(event) => setSearch(event.target.value)} /><kbd>⌘ K</kbd></div>
        <div className="toolbar-actions"><select aria-label="Filter contacts" value={filter} onChange={(event) => setFilter(event.target.value)}><option>All</option><option>Lead</option><option>Guest</option><option>Customer</option></select>{selectedIds.length > 0 && <Button kind="quiet" onClick={onDeleteSelected}><Trash2 size={15} /> Delete {selectedIds.length}</Button>}<Button onClick={onImport}><CloudUpload size={15} /> Import CSV</Button><Button kind="primary" onClick={onAdd}><Plus size={15} /> Add contact</Button></div>
      </div>
      <div className="table-scroll">
        <div className="table-head contacts-head"><span><input type="checkbox" aria-label="Select all contacts" /></span><span>CONTACT</span><span>CATEGORY</span><span>STATUS</span><span>LOCATION</span><span>OPT-IN</span><span /></div>
        {contacts.length ? contacts.map((contact) => <div className="contacts-row" key={contact.id ?? contact.phone}>
          <span><input type="checkbox" aria-label={`Select ${contact.name}`} checked={selectedIds.includes(contact.id ?? contact.phone)} onChange={() => onToggleSelected(contact)} /></span>
          <span className="contact-identity"><Avatar contact={contact} small /><span><strong>{contact.name}</strong><small>{contact.phone}</small><ContactGroupBadges contact={contact} groups={groups} /></span></span>
          <span><span className={`status-chip ${contact.category === 'Lead' ? 'status-lead' : contact.category === 'Guest' ? 'status-guest' : 'status-customer'}`}>{contact.category}</span></span>
          <span className="contact-status">{contact.status}</span>
          <span className="contact-status">{contact.city}</span>
          <span className={contact.optedIn ? 'opted-in' : 'opted-out'}>{contact.optedIn ? <><Check size={13} /> Opted in</> : <><X size={13} /> Opted out</>}</span>
          <span><button className="row-action" aria-label={`Actions for ${contact.name}`} onClick={() => contact.category !== 'Customer' && onConvert(contact)}><MoreHorizontal size={18} /></button></span>
        </div>) : <div className="empty-state"><Search size={22} /><strong>No contacts found</strong><span>Try a different search or filter.</span></div>}
      </div>
      <div className="table-pagination"><span>Showing <strong>{contacts.length ? 1 : 0}–{contacts.length}</strong> of <strong>{contacts.length}</strong> contacts</span><div><button aria-label="Previous page" disabled><ChevronLeft size={16} /></button><button className="pagination-current">1</button><button aria-label="Next page" disabled><ChevronRight size={16} /></button></div></div>
    </div>
    <div className="import-tip"><div className="tip-icon"><CloudUpload size={17} /></div><div><strong>Bring your audience with you</strong><span>Import contacts into multiple groups for targeted campaigns. Imported contacts still need recorded consent before sending.</span></div><button onClick={onImport}>Import contacts <ArrowRight size={14} /></button></div>
  </>
}

function InboxPage({ contacts, activeChat, setActiveChat, messages, draft, setDraft, onSend, chatFilter, setChatFilter, current }: { contacts: Contact[]; activeChat: string; setActiveChat: (name: string) => void; messages: Message[]; draft: string; setDraft: (value: string) => void; onSend: (event: FormEvent<HTMLFormElement>) => void; chatFilter: string; setChatFilter: (value: string) => void; current: Contact }) {
  const chatContacts = contacts.filter((contact) => Boolean(initialMessages[contact.name]) && (chatFilter === 'All chats' || (chatFilter === 'Unread' ? ['Aarav Mehta', 'Priya Sharma'].includes(contact.name) : chatFilter === 'Unassigned' ? contact.name === 'Rohan Kapoor' : chatFilter === contact.category.toLowerCase())))
  return <div className="inbox-workspace"><aside className="inbox-list"><div className="inbox-list-top"><div><h2>Inbox</h2><span>{chatContacts.length} conversations</span></div><button className="icon-button" aria-label="New conversation"><Plus size={17} /></button></div><div className="inbox-search"><Search size={15} /><input placeholder="Search conversations" aria-label="Search conversations" /></div><div className="inbox-filters">{['All chats', 'Unread', 'Unassigned'].map((item) => <button className={chatFilter === item ? 'inbox-filter-active' : ''} key={item} onClick={() => setChatFilter(item)}>{item}</button>)}</div><div className="chat-list">{chatContacts.map((contact, index) => <button key={contact.name} className={`chat-preview ${activeChat === contact.name ? 'chat-selected' : ''}`} onClick={() => setActiveChat(contact.name)}><span className="avatar-wrap"><Avatar contact={contact} /></span><span className="chat-preview-copy"><span className="chat-name-line"><strong>{contact.name}</strong><small>{['10:29 AM', '9:48 AM', 'Yesterday', 'Yesterday', 'Mon'][index]}</small></span><span className="chat-message-line">{(initialMessages[contact.name] ?? [{ text: 'Thanks for getting in touch!', from: 'them' as const, time: '' }]).at(-1)?.text}</span><span className={`chat-category ${contact.category.toLowerCase()}`}>{contact.category}</span></span>{index < 2 && <i className="unread-dot" />}</button>)}</div><div className="inbox-list-footer"><span className="demo-small-dot" /> Demo conversations</div></aside><section className="chat-panel"><div className="chat-header"><Avatar contact={current} /><div className="chat-header-copy"><strong>{current.name}</strong><span>{current.phone} · {current.category}</span></div><div className="chat-header-actions"><button aria-label="Voice call"><Phone size={17} /></button><button aria-label="Search messages"><Search size={17} /></button><button aria-label="More conversation options"><MoreHorizontal size={19} /></button></div></div><div className="demo-chat-banner"><span><i /> SAMPLE CONVERSATION</span><span>Not connected to WhatsApp</span></div><div className="message-history"><div className="date-divider"><span>TODAY</span></div>{messages.map((message, index) => <div key={`${activeChat}-${index}`} className={`message-row ${message.from === 'me' ? 'message-outgoing' : ''}`}>{message.from === 'them' && <Avatar contact={current} small />}<div className="message-bubble"><p>{message.text}</p><span>{message.time} {message.from === 'me' && <CheckCheck size={13} />}</span></div></div>)}</div><form className="composer" onSubmit={onSend}><div className="composer-tools"><button type="button" aria-label="Attach file"><Paperclip size={17} /></button><button type="button" aria-label="Add emoji"><Smile size={17} /></button><button type="button" aria-label="Format text"><Bold size={16} /></button></div><textarea aria-label="Write a reply" placeholder="Write a reply... (demo only)" rows={1} value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) { event.preventDefault(); event.currentTarget.form?.requestSubmit() } }} /><button className="send-button" aria-label="Add demo reply" type="submit" disabled={!draft.trim()}><Send size={16} /></button><span className="composer-hint">Press Enter to reply</span></form></section><aside className="contact-detail"><div className="detail-title"><strong>Contact details</strong><button className="icon-button" aria-label="More contact actions"><MoreHorizontal size={18} /></button></div><div className="detail-profile"><Avatar contact={current} /><strong>{current.name}</strong><span>{current.phone}</span><span className={`status-chip ${current.category === 'Lead' ? 'status-lead' : current.category === 'Guest' ? 'status-guest' : 'status-customer'}`}>{current.category}</span></div><div className="detail-actions"><button><Tag size={15} /> Add tag</button><button><UserRound size={15} /> Assign</button></div><div className="detail-section"><span className="detail-label">CONTACT INFORMATION</span><div><small>Email</small><strong>{current.email ?? 'Not provided'}</strong></div><div><small>City</small><strong>{current.city}</strong></div><div><small>Lead source</small><strong>{current.source}</strong></div><div><small>WhatsApp opt-in</small><strong className={current.optedIn ? 'opted-in' : 'opted-out'}>{current.optedIn ? 'Confirmed' : 'Not confirmed'}</strong></div></div><div className="detail-section"><span className="detail-label">ASSIGNED TO</span><div className="assignee-detail"><i className="tiny-avatar tiny-0">AM</i><strong>Alex Morgan</strong><button aria-label="Change assignee"><ChevronDown size={14} /></button></div></div><div className="detail-section"><span className="detail-label">INTERNAL NOTES</span><button className="add-note"><Plus size={14} /> Add a note</button></div><div className="detail-section"><span className="detail-label">ACTIVITY</span><div className="activity-entry"><i /><span><strong>Conversation opened</strong><small>Today, 10:24 AM</small></span></div></div></aside></div>
}

function CampaignsPage({ campaigns, groups, onCreate }: { campaigns: CampaignRecord[]; groups: ContactGroup[]; onCreate: () => void }) {
  const samples = [
    { title: 'December early access', type: 'Template', audience: '2,480', delivered: '2,384 · 96.1%', status: 'Completed', date: 'Dec 12, 2026' },
    { title: 'Weekend collection preview', type: 'Image', audience: '840', delivered: '—', status: 'Scheduled', date: 'Dec 18, 2026' },
    { title: 'Thank you for visiting', type: 'Text', audience: 'Draft', delivered: '—', status: 'Draft', date: 'Dec 10, 2026' },
  ]
  return <>
    <div className="stats-grid campaign-stats"><StatCard label="Total campaigns" value={campaigns.length ? `${campaigns.length}` : '24'} delta={campaigns.length ? 'Saved in this demo' : '3 this month'} icon={Megaphone} /><StatCard label="Active campaigns" value={campaigns.length ? `${campaigns.filter((campaign) => ['sending', 'scheduled'].includes(campaign.status)).length}` : '2'} delta="Demo only" icon={Activity} accent="icon-violet" /><StatCard label="Scheduled" value={campaigns.length ? `${campaigns.filter((campaign) => campaign.status === 'scheduled').length}` : '3'} delta="Demo only" icon={CalendarDays} accent="icon-yellow" /><StatCard label="Completed" value={campaigns.length ? `${campaigns.filter((campaign) => campaign.status === 'completed').length}` : '19'} delta="Demo only" icon={CheckCheck} accent="icon-mint" /></div>
    <div className="panel campaign-list-panel">
      <div className="table-toolbar"><div><h2>All campaigns</h2><p>{campaigns.length ? 'Drafts created in this preview workspace' : 'Sample campaign activity · demo data'}</p></div><div className="toolbar-actions"><button className="filter-button"><Filter size={15} /> Filter</button><Button kind="primary" onClick={onCreate}><Plus size={15} /> Create campaign</Button></div></div>
      <div className="campaign-table-head"><span>CAMPAIGN</span><span>TYPE</span><span>RECIPIENTS</span><span>DELIVERED</span><span>STATUS</span><span>DATE</span></div>
      {campaigns.length ? campaigns.map((campaign) => {
        const audience = groups.find((group) => group.id === campaign.audience_group_id)?.name ?? campaign.audience_category ?? 'All opted-in contacts'
        return <div className="campaign-row" key={campaign.id}>
          <span className="campaign-name"><i><Megaphone size={16} /></i><span className="campaign-name-copy"><strong>{campaign.name}</strong><small>Audience: {audience}</small></span></span>
          <span>{campaign.template_name ? 'Template' : 'Draft'}</span><span>{campaign.total_recipients || 'Draft'}</span><span>{campaign.sent_count ? `${campaign.sent_count} sent` : '—'}</span>
          <span><span className={`campaign-status ${campaign.status}`}>{campaign.status}</span></span><span>{new Date(campaign.created_at).toLocaleDateString()}</span>
        </div>
      }) : samples.map((item) => <div className="campaign-row" key={item.title}><span className="campaign-name"><i><Megaphone size={16} /></i><strong>{item.title}</strong></span><span>{item.type}</span><span>{item.audience}</span><span>{item.delivered}</span><span><span className={`campaign-status ${item.status.toLowerCase()}`}>{item.status}</span></span><span>{item.date}</span></div>)}
    </div>
    <div className="policy-callout"><ShieldCheck size={18} /><span><strong>Consent comes first.</strong> Campaign audiences must be opted in, and business-initiated WhatsApp messages require an approved template.</span></div>
  </>
}
function ScheduledPage() { return <div className="panel placeholder-panel"><div className="placeholder-icon"><CalendarDays size={22} /></div><h2>Coming up next</h2><p>Your scheduled campaigns will appear here. Demo scheduling is not connected to a delivery service.</p><div className="scheduled-item"><span className="scheduled-date"><strong>18</strong><small>DEC</small></span><span><strong>Weekend collection preview</strong><small>840 audience estimate · 10:00 AM</small></span><span className="campaign-status scheduled">Scheduled</span></div><div className="scheduled-item"><span className="scheduled-date"><strong>22</strong><small>DEC</small></span><span><strong>Holiday hours reminder</strong><small>316 audience estimate · 9:30 AM</small></span><span className="campaign-status scheduled">Scheduled</span></div></div> }
function TemplatesPage({ onToast }: { onToast: (message: string) => void }) { return <><div className="template-tabs"><button className="template-tab-active">All templates <span>6</span></button><button>Marketing <span>3</span></button><button>Utility <span>2</span></button><button>Authentication <span>1</span></button><Button kind="primary" onClick={() => onToast('Template creation is available in a connected WhatsApp workspace')}><Plus size={15} /> Create template</Button></div><div className="template-grid">{[{ title: 'December early access', category: 'MARKETING', status: 'Approved', text: 'Hi {{1}}, get early access to our newest collection.' }, { title: 'Order update', category: 'UTILITY', status: 'Approved', text: 'Hello {{1}}, your order {{2}} is on its way.' }, { title: 'Appointment reminder', category: 'UTILITY', status: 'Pending', text: 'Hi {{1}}, a quick reminder about your appointment.' }, { title: 'Welcome offer', category: 'MARKETING', status: 'Draft', text: 'Welcome, {{1}}! Here is something special for you.' }, { title: 'Account verification', category: 'AUTHENTICATION', status: 'Approved', text: 'Your verification code is {{1}}. It expires in 10 minutes.' }, { title: 'New arrivals', category: 'MARKETING', status: 'Rejected', text: 'Explore new arrivals, {{1}}. Find your next favorite.' }].map((item) => <article className="panel template-card" key={item.title}><div className="template-card-top"><span>{item.category}</span><span className={`template-status ${item.status.toLowerCase()}`}><i />{item.status}</span></div><h3>{item.title}</h3><p>{item.text}</p><div className="template-card-footer"><span>English (US)</span><button onClick={() => onToast(`Previewing ${item.title}`)}>Preview <ArrowRight size={13} /></button></div></article>)}</div><div className="policy-callout"><ShieldCheck size={18} /><span><strong>Demo template library.</strong> Only templates approved in Meta Business Manager can be used for real business-initiated messages.</span></div></> }
function MediaPage({ onToast }: { onToast: (message: string) => void }) { return <><div className="media-toolbar"><div className="search-field"><Search size={16} /><input placeholder="Search media..." aria-label="Search media" /></div><Button onClick={() => onToast('File uploads require connected storage')}><CloudUpload size={15} /> Upload files</Button></div><div className="media-grid">{[{ name: 'December collection.jpg', type: 'IMAGE · 1.8 MB', color: 'media-lilac', icon: Image }, { name: 'Holiday campaign.pdf', type: 'PDF · 842 KB', color: 'media-peach', icon: FileText }, { name: 'Product story.mp4', type: 'VIDEO · 12.4 MB', color: 'media-blue', icon: Video }, { name: 'Welcome-banner.png', type: 'IMAGE · 2.1 MB', color: 'media-yellow', icon: Image }].map((file) => <article className="panel media-card" key={file.name}><div className={`media-preview ${file.color}`}><file.icon size={32} strokeWidth={1.3} /></div><div className="media-info"><span><strong>{file.name}</strong><small>{file.type}</small></span><button aria-label={`Actions for ${file.name}`} onClick={() => onToast('Media actions require connected storage')}><MoreHorizontal size={18} /></button></div></article>)}</div><button className="upload-dropzone" onClick={() => onToast('File uploads require connected storage')}><CloudUpload size={23} /><strong>Upload media to your library</strong><span>Drop files here or click to browse · JPG, PNG, MP4, PDF</span></button></> }
function AnalyticsPage() { return <><div className="stats-grid"><StatCard label="Messages sent" value="8,492" delta="18.6%" icon={Send} /><StatCard label="Delivered" value="7,998" delta="94.2%" icon={Check} accent="icon-mint" /><StatCard label="Read" value="6,381" delta="75.2%" icon={MessageCircle} accent="icon-violet" /><StatCard label="Failed" value="494" delta="5.8%" icon={ArrowDownRight} accent="icon-yellow" /></div><div className="panel analytics-panel"><div className="panel-heading"><div><h2>Message volume</h2><p>Daily campaign performance · last 30 days</p></div><button className="date-select"><CalendarDays size={15} /> Last 30 days <ChevronDown size={14} /></button></div><div className="large-bars">{[40,56,46,74,62,82,67,94,74,55,80,63,91,72,100,79,61,86,70,96,78,58,82,69,90,72,57,86,67,95].map((n, i) => <div key={i}><span style={{ height: `${n}%` }} /><small>{i % 5 === 0 ? `Dec ${i + 1}` : ''}</small></div>)}</div></div><article className="panel analytics-summary"><div><span>Delivery rate</span><strong>94.2%</strong><small>7,998 delivered out of 8,492 sent</small></div><div><span>Read rate</span><strong>75.2%</strong><small>6,381 read out of 8,492 sent</small></div><div><span>Failure rate</span><strong>5.8%</strong><small>494 failed delivery attempts</small></div></article><div className="policy-callout"><Activity size={18} /><span>Analytics shown here are illustrative demo metrics, not reports from a connected WhatsApp account.</span><button className="export-link" onClick={() => { const csv = 'Metric,Value\nMessages sent,8492\nDelivered,7998\nRead,6381\nFailed,494'; const link = document.createElement('a'); link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); link.download = 'spido-demo-analytics.csv'; link.click(); URL.revokeObjectURL(link.href) }}><Download size={14} /> Export CSV</button></div></> }
function TeamPage({ onToast }: { onToast: (message: string) => void }) { return <><div className="team-banner"><div className="team-banner-icon"><Users size={19} /></div><div><strong>Your Spido team</strong><span>4 members · Free demo workspace</span></div><Button kind="primary" onClick={() => onToast('Invite management requires connected authentication') }><UserRoundPlus size={15} /> Invite member</Button></div><div className="panel team-panel"><div className="table-head team-head"><span>TEAM MEMBER</span><span>ROLE</span><span>OPEN CONVERSATIONS</span><span>LEADS ASSIGNED</span><span>STATUS</span><span /></div>{[{ name: 'Alex Morgan', initials: 'AM', role: 'Owner', chats: 12, leads: 18, color: 'avatar-lilac' }, { name: 'Priya Shah', initials: 'PS', role: 'Admin', chats: 8, leads: 24, color: 'avatar-peach' }, { name: 'Jordan Reed', initials: 'JR', role: 'Agent', chats: 15, leads: 12, color: 'avatar-blue' }, { name: 'Sam Lee', initials: 'SL', role: 'Agent', chats: 6, leads: 9, color: 'avatar-green' }].map((person) => <div className="team-row" key={person.name}><span className="contact-identity"><span className={`avatar avatar-small ${person.color}`}>{person.initials}</span><span><strong>{person.name}</strong><small>{person.name.split(' ')[0].toLowerCase()}@spido.demo</small></span></span><span className="role-chip">{person.role}</span><span>{person.chats}</span><span>{person.leads}</span><span className="team-active"><i /> Active</span><button className="row-action" onClick={() => onToast('Team management requires connected authentication')} aria-label={`Manage ${person.name}`}><MoreHorizontal size={18} /></button></div>)}</div><div className="policy-callout"><ShieldCheck size={18} /><span>Roles and activity are sample data. Real team access control requires secure authentication.</span></div></> }
function IntegrationPage({ onToast }: { onToast: (message: string) => void }) { return <div className="integration-layout"><div className="integration-main"><div className="panel integration-card"><div className="integration-brand"><div className="wa-mark"><MessageCircle size={23} /></div><div><h2>WhatsApp Business Platform</h2><p>Official messaging via Meta Cloud API</p></div><span className="connection-badge"><i /> Not connected</span></div><div className="integration-divider" /><p className="integration-copy">Connect your WhatsApp Business account to manage conversations, sync approved templates, and send compliant campaigns.</p><div className="integration-fields"><label className="field-label">Meta Business Account ID<input placeholder="Enter your business account ID" disabled /></label><label className="field-label">WhatsApp Business Account ID<input placeholder="Enter your WhatsApp account ID" disabled /></label><label className="field-label">Phone Number ID<input placeholder="Enter your phone number ID" disabled /></label><label className="field-label">Access token<input type="password" placeholder="Stored securely on your server" disabled /></label></div><div className="connect-empty"><ShieldCheck size={17} /><span>Credentials are not configured. Add a secure backend and Meta connection to enable these settings.</span></div><div className="integration-actions"><Button onClick={() => onToast('No integration is connected in this demo')}><Activity size={15} /> Test connection</Button><Button kind="primary" onClick={() => onToast('Connect Supabase and configure Meta Cloud API to continue')} disabled>Connect WhatsApp</Button></div></div><div className="panel webhook-card"><div className="panel-heading"><div><h2>Webhook configuration</h2><p>Receive messages and delivery updates</p></div><span className="connection-badge"><i /> Inactive</span></div><div className="webhook-row"><span>Webhook URL</span><code className="font-mono">Not configured</code></div><div className="webhook-row"><span>Verification status</span><strong>Awaiting setup</strong></div><div className="webhook-row"><span>Last received event</span><strong>—</strong></div></div></div><aside className="integration-aside"><div className="setup-note"><div className="setup-note-icon"><ShieldCheck size={18} /></div><strong>Built for your security</strong><p>Access tokens must be encrypted and stored server-side. They should never be exposed to the browser.</p></div><div className="setup-note"><div className="setup-note-icon yellow-note"><CircleHelp size={18} /></div><strong>Before you connect</strong><ul><li>Meta Business verification</li><li>WhatsApp Business account</li><li>Approved display name</li><li>Public webhook endpoint</li></ul></div><button className="text-link" onClick={() => onToast('WhatsApp Cloud API documentation opens when connected')}><LifeBuoy size={14} /> WhatsApp integration guide</button></aside></div> }
function AutomationPage({ mode, automations, onSave, onDelete, onToggleActive, onToast }: {
  mode: 'demo' | 'supabase'
  automations: AutomationRecord[]
  onSave: (id: string | undefined, name: string, trigger: string, configuration: Record<string, unknown>) => Promise<AutomationRecord>
  onDelete: (id: string) => Promise<void>
  onToggleActive: (id: string, active: boolean) => Promise<void>
  onToast: (message: string) => void
}) {
  const [editorOpen, setEditorOpen] = useState(false)
  const [editingId, setEditingId] = useState<string>()
  const [search, setSearch] = useState('')
  const [saving, setSaving] = useState(false)
  const [trigger, setTrigger] = useState('A contact sends a message')
  const [flowName, setFlowName] = useState('')
  const [nodes, setNodes] = useState<BotFlowNode[]>([])
  const recipes = [
    { name: 'Welcome new leads', trigger: 'A new lead is added', text: 'Hi {{first_name}}, thanks for your interest! How can we help?' },
    { name: 'After-hours assistant', trigger: 'A contact sends a message', text: 'We are away right now. Leave us a message and our team will follow up soon.' },
    { name: 'Campaign reply router', trigger: 'A contact replies to a campaign', text: 'Thanks for your reply. What would you like our team to help with?' },
  ]
  const filteredFlows = automations.filter((flow) => `${flow.name} ${flow.trigger_type}`.toLowerCase().includes(search.toLowerCase()))

  function startNewFlow(recipe?: (typeof recipes)[number]) {
    setEditingId(undefined)
    setFlowName(recipe?.name ?? 'New bot flow')
    setTrigger(recipe?.trigger ?? 'A contact sends a message')
    const greeting = createBotFlowNode('text_message')
    if (recipe) greeting.text = recipe.text
    setNodes([greeting])
    setEditorOpen(true)
  }

  function editFlow(flow: AutomationRecord) {
    const restored = parseBotFlowNodes(flow.configuration)
    setEditingId(flow.id)
    setFlowName(flow.name)
    setTrigger(flow.trigger_type)
    setNodes(restored.length ? restored : [createBotFlowNode('text_message')])
    setEditorOpen(true)
  }

  function updateNode(id: string, update: Partial<BotFlowNode>) {
    setNodes((current) => current.map((node) => node.id === id ? { ...node, ...update } : node))
  }

  function moveNode(index: number, direction: -1 | 1) {
    setNodes((current) => {
      const target = index + direction
      if (target < 0 || target >= current.length) return current
      const reordered = [...current]
      ;[reordered[index], reordered[target]] = [reordered[target], reordered[index]]
      return reordered
    })
  }

  async function saveFlow() {
    if (!flowName.trim()) {
      onToast('Enter a name for this bot flow.')
      return
    }
    setSaving(true)
    try {
      await onSave(editingId, flowName.trim(), trigger, { version: 1, nodes })
      setEditorOpen(false)
    } catch (error) {
      onToast(error instanceof Error ? error.message : 'Unable to save bot flow.')
    } finally {
      setSaving(false)
    }
  }

  async function confirmDelete(flow: AutomationRecord) {
    if (!window.confirm(`Delete "${flow.name}"? This cannot be undone.`)) return
    await onDelete(flow.id)
    if (editingId === flow.id) setEditorOpen(false)
  }

  if (!editorOpen) {
    return <>
      <div className="flow-list-header">
        <div><span className="eyebrow">AUTOMATION</span><h2>Bot flows</h2><p>Build conversation journeys with triggers, messages, and team actions.</p></div>
        <Button kind="primary" onClick={() => startNewFlow()}><Plus size={15} /> Create bot flow</Button>
      </div>
      <div className="flow-draft-notice"><ShieldCheck size={16} /><span><strong>Supported runtime:</strong> inbound text and button flows run after a customer messages you. Wait steps resume during the daily Hobby worker run, which processes up to two queued runs. Other palette actions remain draft-only until supported.</span></div>
      <div className="panel flow-list-panel">
        <div className="flow-list-toolbar">
          <div><h3>All flows</h3><span>{automations.length} saved {automations.length === 1 ? 'flow' : 'flows'}</span></div>
          <label className="search-field flow-search"><Search size={15} /><input aria-label="Search bot flows" placeholder="Search flows..." value={search} onChange={(event) => setSearch(event.target.value)} /></label>
        </div>
        <div className="flow-table-head"><span>FLOW NAME</span><span>TRIGGER</span><span>STATUS</span><span>LAST SAVED</span><span /></div>
        {filteredFlows.length ? filteredFlows.map((flow) => <article className="flow-list-row" key={flow.id}>
          <span className="flow-list-name"><i><Sparkles size={16} /></i><span><strong>{flow.name}</strong><small>WhatsApp conversation flow</small></span></span>
          <span className="flow-list-trigger">{flow.trigger_type}</span>
          <span><span className={`campaign-status ${flow.is_active ? 'active' : 'draft'}`}>{flow.is_active ? 'Active' : 'Draft'}</span></span>
          <span className="flow-list-date">{flow.updated_at ? new Date(flow.updated_at).toLocaleDateString() : flow.created_at ? new Date(flow.created_at).toLocaleDateString() : 'Saved'}</span>
          <span className="flow-list-actions"><button aria-label={`Edit ${flow.name}`} onClick={() => editFlow(flow)}><FileText size={15} /> Edit</button><button disabled={mode !== 'supabase'} aria-label={`${flow.is_active ? 'Pause' : 'Activate'} ${flow.name}`} onClick={() => { const nextActive = !flow.is_active; if (nextActive && !window.confirm('Activate this flow? It may send WhatsApp replies to customers who message this number.')) return; void onToggleActive(flow.id, nextActive) }}>{flow.is_active ? 'Pause' : 'Activate'}</button><button aria-label={`Delete ${flow.name}`} onClick={() => void confirmDelete(flow)}><Trash2 size={15} /></button></span>
        </article>) : <div className="flow-list-empty"><Sparkles size={24} /><strong>{search ? 'No matching flows' : 'No bot flows yet'}</strong><span>{search ? 'Try another search.' : 'Create a flow to start building a customer journey.'}</span>{!search && <Button kind="secondary" onClick={() => startNewFlow()}><Plus size={14} /> Create your first flow</Button>}</div>}
      </div>
      <div className="automation-section-heading"><div><h2>Start with a recipe</h2><p>Use a starting point, then customize every step.</p></div></div>
      <div className="automation-grid">{recipes.map((recipe, index) => {
        const RecipeIcon = index === 0 ? UserRoundPlus : index === 1 ? Clock3 : MessageCircle
        return <article className="panel automation-card" key={recipe.name}><div className="automation-card-top"><span><RecipeIcon size={18} /></span><button aria-label={`Use ${recipe.name} recipe`} onClick={() => startNewFlow(recipe)}><ArrowRight size={16} /></button></div><h3>{recipe.name}</h3><p>{recipe.trigger}</p><div><span className="campaign-status draft">Recipe</span><button className="text-link" onClick={() => startNewFlow(recipe)}>Use recipe <ArrowRight size={13} /></button></div></article>
      })}</div>
    </>
  }

  return <div className="flow-editor">
    <header className="flow-editor-header">
      <button className="flow-back-button" onClick={() => setEditorOpen(false)}><ChevronLeft size={16} /> All flows</button>
      <div className="flow-editor-heading"><div><span className="eyebrow">BOT FLOW DESIGNER</span><input className="bot-flow-name" aria-label="Flow name" value={flowName} onChange={(event) => setFlowName(event.target.value)} /></div><span className="campaign-status draft">Draft</span></div>
      <Button kind="primary" onClick={() => void saveFlow()} disabled={saving}>{saving ? 'Saving...' : <><Check size={15} /> Save draft</>}</Button>
    </header>
    <div className="flow-draft-notice"><ShieldCheck size={16} /><span><strong>Runtime support:</strong> inbound text, quick replies, waits, handoff, and end are executable. Wait steps are checked daily on Vercel Hobby (up to two queued runs per check); media, templates, location, and CTA steps must be removed before activation.</span></div>
    <div className="flow-editor-workspace">
      <aside className="panel flow-palette">
        <div className="flow-palette-heading"><strong>Components</strong><small>Add steps to your flow</small></div>
        {(['MESSAGES', 'INTERACTIVE', 'LOGIC'] as const).map((category) => <section className="flow-palette-group" key={category}>
          <span>{category}</span>
          {botFlowComponents.filter((item) => item.category === category).map((component) => {
            const ComponentIcon = component.icon
            return <button key={component.type} title={component.description} onClick={() => setNodes((current) => [...current, createBotFlowNode(component.type)])}><ComponentIcon size={15} /><span>{component.title}</span><Plus size={13} /></button>
          })}
        </section>)}
      </aside>
      <section className="panel flow-canvas-panel" aria-label="Bot flow canvas">
        <div className="flow-canvas-toolbar"><div><strong>Flow canvas</strong><span>{nodes.length} {nodes.length === 1 ? 'step' : 'steps'}</span></div><label className="field-label">START WHEN<select aria-label="Flow trigger" value={trigger} onChange={(event) => setTrigger(event.target.value)}><option>A contact sends a message</option><option>A new lead is added</option><option>A contact replies to a campaign</option><option>A contact matches a segment</option></select></label></div>
        <div className="flow-canvas-viewport">
          <div className="flow-canvas-track">
            <article className="flow-start-node"><span><Sparkles size={15} /></span><div><strong>Start</strong><small>{trigger}</small></div></article>
            {nodes.map((node, index) => {
              const component = botFlowComponents.find((item) => item.type === node.type)!
              const NodeIcon = component.icon
              const supportsOptions = node.type === 'button_message' || node.type === 'list_message'
              return <div className="flow-node-group" key={node.id}>
                <div className="flow-node-connector"><i /><ArrowRight size={15} /></div>
                <article className="flow-node-card">
                  <header><span className="flow-node-icon"><NodeIcon size={15} /></span><strong>{component.title}</strong><div><button aria-label={`Move ${component.title} earlier`} disabled={index === 0} onClick={() => moveNode(index, -1)}><ChevronLeft size={14} /></button><button aria-label={`Move ${component.title} later`} disabled={index === nodes.length - 1} onClick={() => moveNode(index, 1)}><ChevronRight size={14} /></button><button aria-label={`Remove ${component.title}`} onClick={() => setNodes((current) => current.filter((item) => item.id !== node.id))}><X size={14} /></button></div></header>
                  <label className="field-label">{supportsOptions ? 'Message' : 'Details'}<textarea rows={3} value={node.text} onChange={(event) => updateNode(node.id, { text: event.target.value })} /></label>
                  {supportsOptions && <label className="field-label flow-options-field">Reply choices<textarea rows={3} value={node.options.join('\n')} onChange={(event) => updateNode(node.id, { options: event.target.value.split('\n') })} /><small>Enter up to three choices. Any customer reply resumes the next step; branching is not supported yet.</small></label>}
                  <footer>STEP {String(index + 1).padStart(2, '0')}</footer>
                </article>
              </div>
            })}
            <div className="flow-canvas-end">{nodes.length ? 'End' : 'Add a component from the left to begin'}</div>
          </div>
        </div>
        <div className="flow-canvas-footer"><span><ShieldCheck size={14} /> Check consent before any outbound message.</span><Button kind="primary" onClick={() => void saveFlow()} disabled={saving}>{saving ? 'Saving...' : 'Save draft'}</Button></div>
      </section>
    </div>
  </div>
}
function SettingsPage({ onToast }: { onToast: (message: string) => void }) { return <div className="settings-layout"><aside className="panel settings-nav">{['Workspace profile', 'Brand & appearance', 'Notifications', 'Privacy & consent', 'Data & exports'].map((item, index) => <button key={item} className={index === 0 ? 'settings-nav-active' : ''} onClick={() => onToast(`${item} settings are preview-only`)}>{item}<ChevronRight size={15} /></button>)}</aside><div className="panel settings-main"><div className="settings-section"><h2>Workspace profile</h2><p>Basic details for your Spido workspace.</p><div className="settings-form"><label className="field-label">Workspace name<input defaultValue="Spido Workspace" /></label><label className="field-label">Workspace URL<div className="domain-input"><span>spido.app/</span><input defaultValue="spido-workspace" /></div></label><label className="field-label">Business description<textarea rows={3} defaultValue="A friendly place for every customer conversation." /></label></div><div className="consent-note"><ShieldCheck size={16} /><span>Settings are local preview only and will reset when this page refreshes.</span></div><div className="settings-save"><Button kind="primary" onClick={() => onToast('Settings saved in this preview session')}>Save changes</Button></div></div><div className="settings-section"><h2>Data and privacy</h2><p>Manage consent and sample data in this preview.</p><button className="data-action" onClick={() => onToast('No personal data is persisted in this demo')}><Archive size={16} /><span><strong>Preview data</strong><small>Sample records are held in memory only.</small></span><ArrowRight size={15} /></button><button className="data-action" onClick={() => onToast('Authentication is not connected')}><LogOut size={16} /><span><strong>Sign-in security</strong><small>Login management requires secure authentication.</small></span><ArrowRight size={15} /></button></div></div></div> }
