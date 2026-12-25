import type { CreateContact } from '@getbrevo/brevo'
import type { Infer } from '@vinejs/vine/types'
import type { createLeadValidator } from '#validators/newsletter'

type Contact = {
  id: number
  emailBlacklisted: boolean
  listIds: number[]
  listUnsubscribed?: number[]
}

type Contacts = {
  createContact(input: CreateContact): Promise<unknown>
  getContactInfo(email: string): Promise<{ body: Contact }>
  addContactToList(listId: number, input: { ids: number[] }): Promise<unknown>
}

function isDuplicate(error: unknown) {
  if (!error || typeof error !== 'object') return false
  const response = 'response' in error ? error.response : undefined
  const body =
    'body' in error
      ? error.body
      : response && typeof response === 'object' && 'body' in response
        ? response.body
        : undefined
  return !!body && typeof body === 'object' && 'code' in body && body.code === 'duplicate_parameter'
}

function membership(contact: Contact, listId: number) {
  if (
    !Number.isSafeInteger(contact.id) ||
    contact.id <= 0 ||
    typeof contact.emailBlacklisted !== 'boolean' ||
    !Array.isArray(contact.listIds) ||
    !contact.listIds.every(Number.isSafeInteger) ||
    (contact.listUnsubscribed !== undefined &&
      (!Array.isArray(contact.listUnsubscribed) ||
        !contact.listUnsubscribed.every(Number.isSafeInteger)))
  )
    throw new Error('Invalid contact status')
  if (contact.emailBlacklisted || contact.listUnsubscribed?.includes(listId)) return 'suppressed'
  return contact.listIds.includes(listId) ? 'member' : 'absent'
}

export async function registerNewsletterContact(
  contacts: Contacts,
  payload: Infer<typeof createLeadValidator>,
  listId: number
) {
  if (!Number.isSafeInteger(listId) || listId < 1) throw new Error('Invalid newsletter list')
  const attributes: Record<string, string> = {
    IS_ARTIST: payload.type === 'artist' ? 'true' : 'false',
  }
  if (payload.artistName !== undefined) attributes.ARTIST_NAME = payload.artistName
  if (payload.role !== undefined) attributes.ROLE = payload.role
  if (payload.username !== undefined) attributes.USERNAME = payload.username

  // Never upsert on the shared account. Only a brand new contact gets form attributes.
  try {
    await contacts.createContact({
      email: payload.email,
      listIds: [listId],
      updateEnabled: false,
      // Brevo SDK 2.2 types attribute values as objects, but the API also accepts strings.
      attributes: attributes as unknown as CreateContact['attributes'],
    })
    return
  } catch (error) {
    if (!isDuplicate(error)) throw new Error('Newsletter unavailable')
  }

  const { body: contact } = await contacts.getContactInfo(payload.email)
  if (membership(contact, listId) !== 'absent') return

  // Only attach this list. The response may describe partial failure even on HTTP 201.
  // Read back the membership, including when a concurrent submission won the race.
  try {
    await contacts.addContactToList(listId, { ids: [contact.id] })
  } catch {
    // A transport failure can also occur after the provider applied the change.
  }
  const { body: current } = await contacts.getContactInfo(payload.email)
  if (current.id !== contact.id || membership(current, listId) === 'absent') {
    throw new Error('Newsletter membership not confirmed')
  }
}
