import { test } from '@japa/runner'
import { mock } from 'node:test'
import { countSignups } from '#services/newsletter_list'
import { recordShop, validCovers } from '#services/record_shop'

const listId = 42
const opening = '2026-12-24T00:00:00.000Z'
const contact = (id: number) => ({
  id,
  email: `fixture-${id}@example.test`,
  createdAt: opening,
  emailBlacklisted: false,
  listIds: [listId],
})
const catalogue = async () => ({ releases: [], totals: { releases: 42, artists: 12 } })

test.group('Maco’misyon record shop', (group) => {
  group.each.setup(() => {
    const original = globalThis.fetch
    globalThis.fetch = async () => {
      throw new Error('Unexpected network request')
    }
    return () => {
      globalThis.fetch = original
    }
  })

  test('does not contact Brevo without a valid UTC opening', async ({ assert }) => {
    let calls = 0
    globalThis.fetch = async () => {
      calls++
      return Response.json({ count: 0, contacts: [] })
    }
    for (const date of [undefined, '2026-02-31T12:00:00Z', '2026-12-24T00:00:00']) {
      const read = recordShop(catalogue, 'fixture', listId, date)
      const { newsletter } = await read()
      assert.deepEqual(newsletter, { count: null, since: null })
    }
    assert.equal(calls, 0)
  })

  test('returns zero for an empty list and null when Brevo is unavailable', async ({ assert }) => {
    globalThis.fetch = async () => Response.json({ count: 0, contacts: [] })
    const empty = await recordShop(catalogue, 'fixture', listId, opening)()
    assert.deepEqual(empty.newsletter, { count: 0, since: opening })

    globalThis.fetch = async () => new Response(null, { status: 503 })
    const unavailable = await recordShop(catalogue, 'fixture', listId, opening)()
    assert.deepEqual(unavailable.newsletter, { count: null, since: opening })
    assert.deepEqual(unavailable.totals, empty.totals)
  })

  test('counts active contacts across pages, including the opening instant', async ({ assert }) => {
    const offsets: string[] = []
    globalThis.fetch = async (input) => {
      const url = new URL(String(input))
      assert.equal(url.pathname, `/v3/contacts/lists/${listId}/contacts`)
      offsets.push(url.searchParams.get('offset')!)
      const contacts =
        offsets.length === 1
          ? [contact(1), { ...contact(2), emailBlacklisted: true }]
          : [
              { ...contact(3), listUnsubscribed: [listId] },
              { ...contact(4), listUnsubscribed: [99] },
              { ...contact(5), createdAt: '2026-12-23T23:59:59.999Z', modifiedAt: opening },
            ]
      return Response.json({ contacts, count: 5 })
    }
    assert.equal(await countSignups(opening, 'fixture', listId), 2)
    assert.deepEqual(offsets, ['0', '2'])
  })

  test('never publishes a partial count from missing or duplicate pages', async ({ assert }) => {
    for (const last of [[], [contact(1)]]) {
      const pages = [[contact(1)], last]
      globalThis.fetch = async () => Response.json({ count: 2, contacts: pages.shift() })
      const read = recordShop(catalogue, 'fixture', listId, opening)
      const { newsletter } = await read()
      assert.deepEqual(newsletter, { count: null, since: opening })
      assert.isEmpty(pages)
    }
  })

  test('shares one refresh for five minutes and keeps only the catalogue on failure', async ({
    assert,
    cleanup,
  }) => {
    let now = Date.parse(opening)
    const clock = mock.method(Date, 'now', () => now)
    cleanup(() => clock.mock.restore())
    let calls = 0
    globalThis.fetch = async () =>
      ++calls === 1
        ? Response.json({ count: 1, contacts: [contact(1)] })
        : new Response(null, { status: 503 })
    let queries = 0
    const read = recordShop(
      async () => {
        if (++queries > 1) throw new Error('Catalogue unavailable')
        return catalogue()
      },
      'fixture',
      listId,
      opening
    )
    const [first, concurrent] = await Promise.all([read(), read()])
    assert.equal(first.newsletter.count, 1)
    assert.deepEqual(concurrent, first)
    now += 299_999
    assert.deepEqual(await read(), first)
    assert.equal(calls, 1)
    now++
    assert.deepEqual(await read(), { ...first, newsletter: { count: null, since: opening } })
    assert.equal(calls, 2)
    assert.equal(queries, 2)
  })

  test('probes only trusted image paths and returns up to 24 working covers in order', async ({
    assert,
  }) => {
    const rows = Array.from({ length: 28 }, (_, i) => ({
      id: String(i),
      title: 'Single',
      artist: 'Fixture',
      date: '2026-12-20',
      url: 'https://example.test/sorties/single',
      cover: `https://i.scdn.co/image/${String(i).padStart(40, '0')}`,
    }))
    rows[0].cover = 'https://i.scdn.co.example.test/image/' + 'a'.repeat(40)
    globalThis.fetch = async (input, options) => {
      assert.notEqual(String(input), rows[0].cover)
      assert.equal(options?.method, 'HEAD')
      assert.equal(options?.redirect, 'error')
      if (input === rows[1].cover) return new Response(null, { status: 404 })
      const type = input === rows[2].cover ? 'text/html' : 'image/jpeg'
      return new Response(null, { headers: { 'Content-Type': type } })
    }
    assert.deepEqual(await validCovers(rows), rows.slice(3, 27))
  })
})
