export type ZipEntry = {
  name: string
  data: Uint8Array
}

export function createZip(entries: readonly ZipEntry[]): Uint8Array<ArrayBuffer>
