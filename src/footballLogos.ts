const teamCrestIds: Record<string, number> = {
  arsenal: 57,
  liverpool: 64,
  'manchester-city': 65,
  'manchester-united': 66,
  chelsea: 61,
  'tottenham-hotspur': 73,
  'real-madrid': 86,
  barcelona: 81,
  'atletico-madrid': 78,
  'bayern-munich': 5,
  'borussia-dortmund': 4,
  'bayer-leverkusen': 3,
  'rb-leipzig': 721,
  'paris-saint-germain': 524,
  marseille: 516,
  inter: 108,
  juventus: 109,
  milan: 98,
  napoli: 113,
  roma: 100,
}

const leagueLogoIds: Record<string, number> = {
  'premier-league': 39,
  'english-premier-league': 39,
  'la-liga': 140,
  laliga: 140,
  'serie-a': 135,
  bundesliga: 78,
  'ligue-1': 61,
  ligue1: 61,
  'uefa-champions-league': 2,
  'europa-league': 3,
  international: 1,
}

export function teamCrestUrl(slug?: string) {
  const crestId = slug ? teamCrestIds[slug.toLowerCase()] : undefined
  return crestId ? `https://crests.football-data.org/${crestId}.png` : null
}

export function leagueLogoUrl(slug?: string) {
  const normalizedSlug = slug?.toLowerCase().replaceAll('_', '-')
  const logoId = normalizedSlug ? leagueLogoIds[normalizedSlug] : undefined
  return logoId ? `https://media.api-sports.io/football/leagues/${logoId}.png` : null
}
