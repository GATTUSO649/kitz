import { z } from 'zod'
import { normalizeKenyanPhone } from './security.js'

const inputSchema = z.object({
  facebookUrl: z.string().trim().max(2048).optional().default(''),
  instagramUrl: z.string().trim().max(2048).optional().default(''),
  tiktokUrl: z.string().trim().max(2048).optional().default(''),
  xUrl: z.string().trim().max(2048).optional().default(''),
  youtubeUrl: z.string().trim().max(2048).optional().default(''),
  telegramUrl: z.string().trim().max(2048).optional().default(''),
  whatsappPhone: z.string().trim().max(24).optional().default(''),
  contactEmail: z.string().trim().max(254).optional().default(''),
  contactPhone: z.string().trim().max(24).optional().default(''),
})

function normalizeProfileUrl(value: string, hosts: string[]): string | null | undefined {
  if (!value) return null
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' || !hosts.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`))) return undefined
    return url.toString()
  } catch {
    return undefined
  }
}

export type MarketplaceSocialLinks = {
  facebookUrl: string | null
  instagramUrl: string | null
  tiktokUrl: string | null
  xUrl: string | null
  youtubeUrl: string | null
  telegramUrl: string | null
  whatsappPhone: string | null
  whatsappUrl: string | null
  contactEmail: string | null
  contactPhone: string | null
}

export function parseMarketplaceSocialLinks(value: unknown): { success: true; data: MarketplaceSocialLinks } | { success: false; message: string } {
  const parsed = inputSchema.safeParse(value)
  if (!parsed.success) return { success: false, message: 'Enter valid social URLs and a Kenyan WhatsApp mobile number.' }
  const facebookUrl = normalizeProfileUrl(parsed.data.facebookUrl, ['facebook.com', 'fb.com'])
  const instagramUrl = normalizeProfileUrl(parsed.data.instagramUrl, ['instagram.com'])
  const tiktokUrl = normalizeProfileUrl(parsed.data.tiktokUrl, ['tiktok.com'])
  const xUrl = normalizeProfileUrl(parsed.data.xUrl, ['x.com', 'twitter.com'])
  const youtubeUrl = normalizeProfileUrl(parsed.data.youtubeUrl, ['youtube.com', 'youtu.be'])
  const telegramUrl = normalizeProfileUrl(parsed.data.telegramUrl, ['t.me', 'telegram.me'])
  const contactEmail = parsed.data.contactEmail ? parsed.data.contactEmail.toLowerCase() : null
  if (facebookUrl === undefined || instagramUrl === undefined || tiktokUrl === undefined || xUrl === undefined
    || youtubeUrl === undefined || telegramUrl === undefined
    || contactEmail && !z.string().email().safeParse(contactEmail).success) {
    return { success: false, message: 'Social links must use HTTPS and point to a supported social network.' }
  }
  let whatsappPhone: string | null = null
  if (parsed.data.whatsappPhone) {
    try {
      whatsappPhone = normalizeKenyanPhone(parsed.data.whatsappPhone)
    } catch {
      return { success: false, message: 'Enter a valid Kenyan mobile number for WhatsApp.' }
    }
  }
  let contactPhone: string | null = null
  if (parsed.data.contactPhone) {
    try {
      contactPhone = normalizeKenyanPhone(parsed.data.contactPhone)
    } catch {
      return { success: false, message: 'Enter a valid Kenyan mobile number for the contact phone.' }
    }
  }
  return {
    success: true,
    data: {
      facebookUrl,
      instagramUrl,
      tiktokUrl,
      xUrl,
      youtubeUrl,
      telegramUrl,
      whatsappPhone,
      whatsappUrl: whatsappPhone ? `https://wa.me/${whatsappPhone}` : null,
      contactEmail,
      contactPhone,
    },
  }
}
