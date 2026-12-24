import { test } from '@japa/runner'
import { readFile } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'

test('Umami keeps campaign attribution on public routes without form or search parameters', async ({
  assert,
}) => {
  const view = await readFile(
    new URL('../../resources/views/inertia_layout.edge', import.meta.url),
    'utf8'
  )
  const script = view.match(/<script>([^<]*window\.stayconnectBeforeSend[^<]*)<\/script>/)?.[1]
  assert.isDefined(script)
  const location = new URL(
    'https://example.test/?utm_source=macomisyon&q=private#newsletter-section'
  )
  const window = {} as {
    stayconnectBeforeSend: (
      type: string,
      payload: object
    ) => false | { url: string; data: { utm_source: string } }
  }
  runInNewContext(script!, { location, window, URL, URLSearchParams })
  for (const slug of ["l'artiste", 'l%27artiste', 'live-(feat.-a)!', 'a+b', 'a%2Bb']) {
    location.href = 'https://example.test/sorties/' + slug
    const event = window.stayconnectBeforeSend('event', {
      url: location.href,
      name: 'release-opened',
      referrer: 'https://example.test/artistes?q=private',
    })
    if (!event) throw new Error('Public event suppressed')
    assert.equal(event.data.utm_source, 'macomisyon')
    assert.equal(new URL(event.url).search, '?utm_source=macomisyon')
    assert.notInclude(JSON.stringify(event), 'private')
  }
  for (const path of [
    '/mon-compte',
    '/reset-password',
    '/sorties/x%40example.test',
    '/sorties/x%2Fy',
  ]) {
    location.pathname = path
    assert.isFalse(window.stayconnectBeforeSend('event', { url: location.href }))
  }
})
