import type { MetadataRoute } from 'next'

export default function manifest(): MetadataRoute.Manifest {
    return {
        name: 'Vision Education',
        short_name: 'Vision Education',
        lang: 'vi',
        start_url: '/login',
        display: 'standalone',
        background_color: '#ffffff',
        icons: [
            { src: '/ve-icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: '/ve-icon-512.png', sizes: '512x512', type: 'image/png' },
        ],
    }
}
