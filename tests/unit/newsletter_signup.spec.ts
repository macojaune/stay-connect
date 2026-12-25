import { test } from '@japa/runner'
import type { CreateContact } from '@getbrevo/brevo'
import { registerNewsletterContact } from '#services/newsletter_signup'

const listener = { type: 'user', email: 'listener@example.test', username: 'test' }
const artist = { type: 'artist', email: 'artist@example.test', artistName: 'Test', role: 'Manager' }
const listId = 42

function fakeBrevo(known = true) {
  const contact = {
    id: 123,
    emailBlacklisted: false,
    listIds: [17],
    listUnsubscribed: [] as number[],
    attributes: { USERNAME: 'existing' },
  }
  const created: CreateContact[] = []
  const added: { list: number; ids: number[] }[] = []
  const reads: string[] = []
  const api = {
    async createContact(input: CreateContact) {
      created.push(input)
      if (known) throw { response: { body: { code: 'duplicate_parameter' } } }
    },
    async getContactInfo(email: string) {
      reads.push(email)
      return { body: structuredClone(contact) }
    },
    async addContactToList(list: number, input: { ids: number[] }) {
      added.push({ list, ...input })
      contact.listIds.push(list)
    },
  }
  return { contact, api, added, created, reads }
}

test.group('Single weekly newsletter list (fake Brevo)', () => {
  for (const payload of [listener, artist]) {
    test(`creates a new ${payload.type} on the weekly list only`, async ({ assert }) => {
      const { api, created, reads, added } = fakeBrevo(false)
      await registerNewsletterContact(api, payload, listId)
      assert.deepEqual(created, [
        {
          email: payload.email,
          listIds: [listId],
          updateEnabled: false,
          attributes:
            payload.type === 'artist'
              ? { IS_ARTIST: 'true', ARTIST_NAME: 'Test', ROLE: 'Manager' }
              : { IS_ARTIST: 'false', USERNAME: 'test' },
        },
      ])
      assert.isEmpty(reads)
      assert.isEmpty(added)
    })
  }

  test('joins an existing contact once without editing other subscriptions or attributes', async ({
    assert,
  }) => {
    const { api, contact, created, reads, added } = fakeBrevo()
    contact.listUnsubscribed = [61]
    await registerNewsletterContact(api, artist, listId)
    await registerNewsletterContact(api, artist, listId)
    assert.deepEqual(added, [{ list: listId, ids: [contact.id] }])
    assert.deepEqual(contact.listIds, [17, listId])
    assert.deepEqual(contact.listUnsubscribed, [61])
    assert.deepEqual(contact.attributes, { USERNAME: 'existing' })
    assert.deepEqual(reads, [artist.email, artist.email, artist.email])
    assert.isTrue(created.every((c) => c.updateEnabled === false))
  })

  for (const state of ['member', 'blocked', 'unsubscribed']) {
    test(`leaves a ${state} contact untouched and returns the same result`, async ({ assert }) => {
      const { api, contact, created, added } = fakeBrevo()
      if (state === 'member') contact.listIds.push(listId)
      if (state === 'blocked') contact.emailBlacklisted = true
      if (state === 'unsubscribed') contact.listUnsubscribed.push(listId)
      const before = structuredClone(contact)
      const result = await registerNewsletterContact(api, listener, listId)
      assert.isUndefined(result)
      assert.isFalse(created[0].updateEnabled)
      assert.notProperty(created[0], 'emailBlacklisted')
      assert.isEmpty(added)
      assert.deepEqual(contact, before)
    })
  }

  test('fails closed on outages, invalid status and unconfirmed list additions', async ({
    assert,
  }) => {
    for (const operation of ['createContact', 'getContactInfo', 'addContactToList'] as const) {
      const { api, added } = fakeBrevo()
      api[operation] = async () => {
        throw new Error('Brevo offline')
      }
      await assert.rejects(() => registerNewsletterContact(api, listener, listId))
      assert.isEmpty(added)
    }
    const { api, contact, added } = fakeBrevo()
    api.addContactToList = async () => {}
    await assert.rejects(() => registerNewsletterContact(api, listener, listId))
    contact.listUnsubscribed = [Number.NaN]
    await assert.rejects(() => registerNewsletterContact(api, listener, listId))
    await assert.rejects(() => registerNewsletterContact(api, listener, -1))
    assert.isEmpty(added)
  })
})
