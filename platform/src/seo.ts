const siteOrigin = 'https://matrixx.co.ke'
export type MarketHubRobotsDirective = 'index,follow' | 'noindex,follow' | 'noindex,nofollow'

export function marketHubRobotsDirective(indexable: boolean, followWhenNoindex = false): MarketHubRobotsDirective {
  if (indexable) return 'index,follow'
  return followWhenNoindex ? 'noindex,follow' : 'noindex,nofollow'
}

function ensureMeta(attribute: 'name' | 'property', key: string, value: string) {
  let element = document.head.querySelector<HTMLMetaElement>(`meta[${attribute}="${key}"]`)
  if (!element) {
    element = document.createElement('meta')
    element.setAttribute(attribute, key)
    document.head.append(element)
  }
  element.content = value
}

export function setMarketHubPageMetadata({ title, description, path, indexable = true, robots }: { title: string; description: string; path: string; indexable?: boolean; robots?: MarketHubRobotsDirective }) {
  document.title = title
  ensureMeta('name', 'description', description)
  ensureMeta('name', 'robots', robots ?? marketHubRobotsDirective(indexable))
  ensureMeta('property', 'og:type', 'website')
  ensureMeta('property', 'og:title', title)
  ensureMeta('property', 'og:description', description)
  ensureMeta('property', 'og:url', `${siteOrigin}${path}`)
  ensureMeta('name', 'twitter:card', 'summary_large_image')
  ensureMeta('name', 'twitter:title', title)
  ensureMeta('name', 'twitter:description', description)

  let canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')
  if (!canonical) {
    canonical = document.createElement('link')
    canonical.rel = 'canonical'
    document.head.append(canonical)
  }
  canonical.href = `${siteOrigin}${path}`
}
