import { test } from '@japa/runner'
import type { CreateContact } from '@getbrevo/brevo'
import { registerNewsletterContact, signupError } from '#services/newsletter_signup'
import { NEWSLETTER_LIST_ID } from '#services/newsletter_list'

const listener = { type: 'user', email: 'listener@example.test', username: 'test' }
const recap = 42

test.group('Newsletter signup with a fake Brevo client', () => {
  test('creates a new listener on both lists in one request', async ({ assert }) => {
    const calls: CreateContact[] = []
    const fake = { createContact: async (input: CreateContact) => calls.push(input) }
    await registerNewsletterContact(fake, listener, recap)
    assert.deepEqual(calls, [
      {
        email: listener.email,
        attributes: { IS_ARTIST: 'false', USERNAME: 'test' },
        listIds: [NEWSLETTER_LIST_ID, recap],
        updateEnabled: false,
      },
    ])
  })

  test('keeps artists and opt-out configuration on the original list only', async ({ assert }) => {
    const calls: CreateContact[] = []
    const fake = { createContact: async (input: CreateContact) => calls.push(input) }
    await registerNewsletterContact(fake, listener)
    await registerNewsletterContact(fake, listener, NEWSLETTER_LIST_ID)
    await registerNewsletterContact(
      fake,
      {
        type: 'artist',
        artistName: 'Test',
        role: 'Manager',
        email: 'artist@example.test',
      },
      recap
    )
    assert.deepEqual(
      calls.map((call) => call.listIds),
      Array(3).fill([NEWSLETTER_LIST_ID])
    )
    assert.deepEqual(calls[2].attributes, {
      IS_ARTIST: 'true',
      ARTIST_NAME: 'Test',
      ROLE: 'Manager',
    })
    await assert.rejects(() => registerNewsletterContact(fake, listener, -1))
    assert.lengthOf(calls, 3)
  })

  test('never updates, unblocks or retries an existing contact, even after a duplicate', async ({
    assert,
  }) => {
    const calls: CreateContact[] = []
    const duplicate = {
      response: { body: { code: 'duplicate_parameter', message: listener.email } },
    }
    const fake = {
      async createContact(input: CreateContact) {
        calls.push(input)
        if (!input.updateEnabled) throw duplicate
      },
    }
    await assert.rejects(() => registerNewsletterContact(fake, listener, recap))
    assert.lengthOf(calls, 1)
    assert.isFalse(calls[0].updateEnabled)
    assert.notProperty(calls[0], 'emailBlacklisted')
    assert.include(signupError(duplicate), 'inchangées')
    assert.notInclude(signupError(duplicate), listener.email)
    assert.notInclude(signupError(new Error(listener.email)), listener.email)
  })
})
