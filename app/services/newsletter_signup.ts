import type { CreateContact } from '@getbrevo/brevo'
import type { Infer } from '@vinejs/vine/types'
import type { createLeadValidator } from '#validators/newsletter'
import { NEWSLETTER_LIST_ID } from '#services/newsletter_list'

type Contacts = { createContact(input: CreateContact): Promise<unknown> }

export async function registerNewsletterContact(
  contacts: Contacts,
  payload: Infer<typeof createLeadValidator>,
  recapListId?: number
) {
  const listIds = [NEWSLETTER_LIST_ID]
  if (payload.type === 'user' && recapListId !== undefined) {
    if (!Number.isSafeInteger(recapListId) || recapListId < 1) {
      throw new Error('Invalid weekly recap signup configuration')
    }
    if (recapListId !== NEWSLETTER_LIST_ID) listIds.push(recapListId)
  }

  const attributes: Record<string, string> = {
    IS_ARTIST: payload.type === 'artist' ? 'true' : 'false',
  }
  if (payload.artistName !== undefined) attributes.ARTIST_NAME = payload.artistName
  if (payload.role !== undefined) attributes.ROLE = payload.role
  if (payload.username !== undefined) attributes.USERNAME = payload.username

  // One create-only request. Replays must never change existing consent or list membership.
  await contacts.createContact({
    email: payload.email,
    listIds,
    updateEnabled: false,
    // Brevo SDK 2.2 types attribute values as objects, but the API also accepts strings.
    attributes: attributes as unknown as CreateContact['attributes'],
  })
}

export function signupError(error: unknown) {
  if (typeof error === 'object' && error && 'response' in error) {
    const response = error.response
    if (typeof response === 'object' && response && 'body' in response) {
      const body = response.body
      if (
        typeof body === 'object' &&
        body &&
        'code' in body &&
        body.code === 'duplicate_parameter'
      ) {
        return 'Cette adresse est déjà connue. Tes préférences restent inchangées.'
      }
    }
  }
  return 'Inscription impossible pour le moment. Réessaie plus tard.'
}
