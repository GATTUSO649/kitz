declare module 'spark-md5' {
  const SparkMD5: {
    hashBinary(content: string, raw?: boolean): string
  }
  export default SparkMD5
}
