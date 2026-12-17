import { chromium } from 'playwright-core'

const browser = await chromium.launch({ headless: true, executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', args: ['--no-sandbox'] })
const page = await browser.newPage({ viewport: { width: 375, height: 812 }, isMobile: true })
await page.setExtraHTTPHeaders({ 'Cache-Control': 'no-cache', Pragma: 'no-cache' })
await page.goto('https://matrixx.co.ke/kits?v=4dce4c7', { waitUntil: 'domcontentloaded', timeout: 30_000 })
await page.waitForTimeout(5_000)
const result = await page.evaluate(() => {
  const details = document.querySelector('.shop-directory-filters .shop-category-menu')
  details?.querySelector('summary')?.click()
  const options = details?.querySelector('.shop-category-options')
  const next = details?.nextElementSibling
  const optionsRect = options?.getBoundingClientRect()
  const nextRect = next?.getBoundingClientRect()
  const container = details?.parentElement
  const containerRect = container?.getBoundingClientRect()
  return {
    viewport: window.innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
    containerDisplay: container ? getComputedStyle(container).display : null,
    containerHeight: containerRect ? Math.round(containerRect.height) : null,
    menuPosition: options ? getComputedStyle(options).position : null,
    menuBottom: optionsRect ? Math.round(optionsRect.bottom) : null,
    nextTop: nextRect ? Math.round(nextRect.top) : null,
    overlap: optionsRect && nextRect ? optionsRect.bottom > nextRect.top : null,
  }
})
console.log(JSON.stringify(result))
await browser.close()
