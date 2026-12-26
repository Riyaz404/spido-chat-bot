import { NextResponse } from 'next/server'
import { isAuthorizedCronRequest } from '@/lib/cron-auth'
import { processClaimedAutomationRun } from '@/lib/automation-runtime'
import { createSupabaseAdminClient } from '@/lib/supabase/admin'

export const maxDuration = 60

const CAMPAIGN_LIMIT = 4
const CAMPAIGN_CONCURRENCY = 2

export async function GET(request: Request) {
  if (!isAuthorizedCronRequest(request)) {
    return NextResponse.json({ error: 'Unauthorized worker request.' }, { status: 401 })
  }
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return NextResponse.json({ error: 'Background worker Supabase configuration is incomplete.' }, { status: 503 })
  }

  const supabase = createSupabaseAdminClient()
  const now = new Date().toISOString()
  const staleClaimedAt = new Date(Date.now() - 5 * 60_000).toISOString()
  const { error: staleRunError } = await supabase.from('automation_runs')
    .update({ status: 'failed', claimed_at: null, last_error: 'Worker stopped before completing this run. Review it before retrying.' })
    .eq('status', 'processing')
    .lt('claimed_at', staleClaimedAt)
  if (staleRunError) return NextResponse.json({ error: 'Unable to recover interrupted bot flow runs.' }, { status: 500 })

  const { data: dueCampaigns, error: campaignsError } = await supabase.from('campaigns')
    .select('id')
    .in('status', ['scheduled', 'sending'])
    .not('scheduled_at', 'is', null)
    .lte('scheduled_at', now)
    .order('scheduled_at', { ascending: true })
    .limit(CAMPAIGN_LIMIT)
  if (campaignsError) return NextResponse.json({ error: 'Unable to load scheduled campaigns.' }, { status: 500 })

  const campaignResults: Array<{ campaignId: string; status: number; result: unknown }> = []
  for (let offset = 0; offset < (dueCampaigns ?? []).length; offset += CAMPAIGN_CONCURRENCY) {
    const batch = (dueCampaigns ?? []).slice(offset, offset + CAMPAIGN_CONCURRENCY)
    const results = await Promise.all(batch.map(async (campaign) => {
      try {
        const endpoint = new URL(`/api/campaigns/${campaign.id}/send`, request.url)
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` },
          cache: 'no-store',
          signal: AbortSignal.timeout(50_000),
        })
        const result = await response.json().catch(() => ({ error: 'Campaign worker returned an unreadable response.' }))
        if (!response.ok) console.error('Scheduled campaign batch failed', campaign.id, response.status, result)
        return { campaignId: campaign.id, status: response.status, result }
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unable to dispatch scheduled campaign.'
        console.error('Scheduled campaign worker request failed', campaign.id, message)
        return { campaignId: campaign.id, status: 502, result: { error: message } }
      }
    }))
    campaignResults.push(...results)
  }

  const { data: automationRuns, error: runsError } = await supabase.rpc('claim_automation_runs', { p_limit: 2 })
  if (runsError) return NextResponse.json({ error: 'Unable to claim due bot flow runs.', campaignResults }, { status: 500 })
  let completedAutomationRuns = 0
  let failedAutomationRuns = 0
  for (const run of automationRuns ?? []) {
    try {
      await processClaimedAutomationRun(supabase, run)
      completedAutomationRuns += 1
    } catch (error) {
      failedAutomationRuns += 1
      console.error('Bot flow run failed', run.id, error instanceof Error ? error.message : error)
    }
  }

  return NextResponse.json({
    campaignsChecked: campaignResults.length,
    campaignResults,
    automationRunsClaimed: automationRuns?.length ?? 0,
    completedAutomationRuns,
    failedAutomationRuns,
  })
}
