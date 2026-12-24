import type { HttpContext } from '@adonisjs/core/http'
import { DateTime } from 'luxon'
import Artist from '#models/artist'
import Release from '#models/release'
import { recordShop, validCovers } from '#services/record_shop'
import env from '#start/env'

async function loadCatalogue() {
  const origin = new URL(env.get('APP_URL')).origin
  const now = DateTime.utc().toSQL()
  const published = () => Release.query().where('is_secret', false).where('date', '<=', now)
  const [records, releases, artists] = await Promise.all([
    published()
      .select('id', 'slug', 'date', 'title', 'cover', 'artist_id')
      .whereNotNull('cover')
      .whereNotNull('artist_id')
      .preload('artist', (query) => query.select('id', 'name'))
      .orderBy('date', 'desc')
      .orderBy('id')
      .limit(48),
    published().count('* as total'),
    Artist.query().count('* as total'),
  ])

  const candidates = records.flatMap((record) => {
    const date = record.date.toUTC().toISODate()
    const title = record.title.trim()
    const artist = record.artist?.name.trim()
    if (!date || !record.cover || !artist || !title) return []
    const slug = encodeURIComponent(record.slug || record.id)
    if (slug.length > 512 || slug === '.' || slug === '..') return []
    return [
      {
        id: record.id,
        title: title.slice(0, 200),
        artist: artist.slice(0, 160),
        cover: record.cover,
        date,
        url: `${origin}/sorties/${slug}`,
      },
    ]
  })

  return {
    releases: await validCovers(candidates),
    totals: {
      releases: Number(releases[0].$extras.total),
      artists: Number(artists[0].$extras.total),
    },
  }
}

const snapshot = recordShop(
  loadCatalogue,
  env.get('BREVO_API_KEY'),
  env.get('BREVO_CONTACT_LIST_ID'),
  env.get('MACOMISYON_NEWSLETTER_SINCE')
)

export default class RecordShopController {
  async index({ response }: HttpContext) {
    response.header('Cache-Control', 'no-store')
    try {
      return response.ok(await snapshot())
    } catch {
      response.header('Retry-After', '30')
      return response.status(503).send({ error: 'Catalogue indisponible' })
    }
  }
}
