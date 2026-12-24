type UmamiTracker = {
  track: (event: string, data: Record<string, string>) => void
}

declare global {
  interface Window {
    umami?: UmamiTracker
  }
}

function track(event: string, data: Record<string, string> = {}) {
  if (typeof window === 'undefined') return

  try {
    window.umami?.track(event, data)
  } catch {
    // Analytics must never interrupt an inscription, a pull-up or an external link.
  }
}

export function trackNewsletterCta(section: 'hero' | 'navigation' | 'catalogue') {
  track('newsletter-cta-click', { section })
}

export function newsletterTracking(audience: 'listener' | 'artist', onSubscribed: () => void) {
  let subscribed = false
  return {
    onStart: () => track('newsletter-submit', { audience }),
    onSuccess() {
      subscribed = true
      track('newsletter-subscribed', { audience })
      onSubscribed()
    },
    // Inertia calls onFinish even for network failures that bypass onError.
    onFinish(visit: { cancelled: boolean; interrupted: boolean }) {
      if (!subscribed && !visit.cancelled && !visit.interrupted) {
        track('newsletter-error', { audience })
      }
    },
  }
}

export function trackReleaseOpened(release: string) {
  track('release-opened', { release })
}

const platforms = new Set(['spotify', 'apple-music', 'deezer', 'youtube', 'soundcloud', 'tidal'])

export function trackPlatformOpened(platform: string, release: string) {
  track('platform-opened', { platform: platforms.has(platform) ? platform : 'other', release })
}

export function trackArtistOpened() {
  track('artist-opened')
}

export function trackArtistSearch() {
  track('artist-search')
}

export function trackArtistPlatformOpened(label: string) {
  const platform = label.toLowerCase().replace(' ', '-')
  if (platforms.has(platform)) track('platform-opened', { platform })
}

export function trackPullUp(action: 'added' | 'updated' | 'removed', releaseSlug: string) {
  track(`pull-up-${action}`, { release: releaseSlug })
}
