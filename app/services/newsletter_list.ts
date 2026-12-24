import { DateTime } from 'luxon'

// #StayConnect is the form's list. BREVO_CONTACT_LIST_ID is for the separate weekly recap.
export const NEWSLETTER_LIST_ID = 3

export function openingDate(value?: string): string | null {
  if (!value || !/T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|\+00:00)$/.test(value)) return null
  return DateTime.fromISO(value, { zone: 'utc' }).toISO()
}

type Contact = {
  id: number
  createdAt: string
  email?: string
  emailBlacklisted: boolean
  listIds: number[]
  listUnsubscribed?: number[]
}

// The form creates the contact and joins the list in the same request, without upsert.
// Brevo's createdAt dates that creation, not later imports of pre-existing contacts.
// https://developers.brevo.com/reference/get-contacts-from-list
export async function countSignups(since: string, apiKey: string): Promise<number> {
  const start = Date.parse(since)
  const signal = AbortSignal.timeout(5000)
  const seen = new Set<number>()
  let count = 0
  let total: number | undefined
  do {
    const url = new URL(`https://api.brevo.com/v3/contacts/lists/${NEWSLETTER_LIST_ID}/contacts`)
    url.search = `limit=500&offset=${seen.size}&sort=desc`
    const response = await fetch(url, { signal, redirect: 'error', headers: { 'api-key': apiKey } })
    if (!response.ok) throw new Error('Newsletter unavailable')

    const page: { count: number; contacts: Contact[] } = await response.json()
    total ??= page.count
    if (
      !Number.isSafeInteger(total) ||
      total < 0 ||
      total !== page.count ||
      !Array.isArray(page.contacts) ||
      (!page.contacts.length && total > 0) ||
      seen.size + page.contacts.length > total
    )
      throw new Error('Incomplete newsletter page')

    for (const contact of page.contacts) {
      const created = Date.parse(contact.createdAt)
      if (
        !Number.isSafeInteger(contact.id) ||
        seen.has(contact.id) ||
        !Number.isFinite(created) ||
        typeof contact.emailBlacklisted !== 'boolean' ||
        !Array.isArray(contact.listIds) ||
        !contact.listIds.includes(NEWSLETTER_LIST_ID) ||
        (contact.listUnsubscribed !== undefined && !Array.isArray(contact.listUnsubscribed))
      )
        throw new Error('Inconsistent newsletter page')
      seen.add(contact.id)
      if (
        created >= start &&
        contact.email &&
        !contact.emailBlacklisted &&
        !contact.listUnsubscribed?.includes(NEWSLETTER_LIST_ID)
      )
        count++
    }
  } while (seen.size < total)
  return count
}
