export function downloadBlob(data: Blob, filename: string, releaseAfterMs = 30_000) {
    const link = document.createElement('a')
    const url = URL.createObjectURL(data)
    link.href = url
    link.download = filename
    try {
        link.click()
    } finally {
        setTimeout(() => URL.revokeObjectURL(url), releaseAfterMs)
    }
}
