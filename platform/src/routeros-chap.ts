// @ts-expect-error spark-md5 ships without TypeScript declarations.
import SparkMD5 from 'spark-md5'

function hexToBinary(hex: string): string {
  let binary = ''
  for (let index = 0; index < hex.length; index += 2) binary += String.fromCharCode(Number.parseInt(hex.slice(index, index + 2), 16))
  return binary
}

export function routerosChapResponse(chapId: string, chapChallenge: string, password: string): string {
  return SparkMD5.hashBinary(`${hexToBinary(chapId)}${password}${hexToBinary(chapChallenge)}`)
}
