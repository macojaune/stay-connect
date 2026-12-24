import { countSignups, openingDate } from '#services/newsletter_list'

type RecordShopRelease = {
  id: string
  title: string
  artist: string
  cover: string
  date: string
  url: string
}

type Catalogue = {
  releases: RecordShopRelease[]
  totals: { releases: number; artists: number }
}
type Snapshot = Catalogue & {
  updatedAt: string
  newsletter: { count: number | null; since: string | null }
}

export async function validCovers(candidates: RecordShopRelease[]) {
  // Probe only Spotify's immutable image paths. Never follow a catalogue-supplied redirect.
  const allowed = candidates.filter(({ cover }) =>
    /^https:\/\/i\.scdn\.co\/image\/[a-f0-9]{40}$/.test(cover)
  )
  const releases: RecordShopRelease[] = []
  const signal = AbortSignal.timeout(3500)
  for (let i = 0; i < allowed.length && releases.length < 24; i += 8) {
    const batch = allowed.slice(i, i + 8)
    const valid = await Promise.all(
      batch.map(async ({ cover }) => {
        const response = await fetch(cover, { method: 'HEAD', redirect: 'error', signal })
        if (response.status === 404 || response.status === 410) return false
        if (!response.ok) throw new Error('Cover provider unavailable')
        return /^image\/(jpeg|webp|png)\b/i.test(response.headers.get('content-type') ?? '')
      })
    )
    releases.push(...batch.filter((_, index) => valid[index]))
  }
  return releases.slice(0, 24)
}

export function recordShop(
  loadCatalogue: () => Promise<Catalogue>,
  apiKey: string,
  listId: number,
  opening?: string
) {
  const since = openingDate(opening)
  let cached: Snapshot | undefined
  let pending: Promise<Snapshot> | undefined
  let expires = 0

  async function refresh(): Promise<Snapshot> {
    const [catalogue, count] = await Promise.all([
      loadCatalogue().catch(() => null),
      since ? countSignups(since, apiKey, listId).catch(() => null) : null,
    ])
    const fallback = catalogue ?? cached
    expires = Date.now() + (!catalogue || (since && count === null) ? 30_000 : 300_000)
    if (!fallback) throw new Error('Catalogue unavailable')

    // A previous catalogue is still useful during an outage. A stale signup count is not.
    return {
      releases: fallback.releases,
      totals: fallback.totals,
      newsletter: { count, since },
      updatedAt: catalogue ? new Date().toISOString() : cached!.updatedAt,
    }
  }

  return async () => {
    if (Date.now() < expires) {
      if (!cached) throw new Error('Catalogue unavailable')
      return cached
    }
    pending ??= refresh()
      .then((snapshot) => (cached = snapshot))
      .finally(() => {
        pending = undefined
      })
    return pending
  }
}
