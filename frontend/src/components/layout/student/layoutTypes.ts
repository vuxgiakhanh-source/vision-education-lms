export interface UserProfile {
  name: string
  avatarUrl?: string
  role?: string
}

export interface StudentHeaderData {
  items: { title: string; panel: string }[]
  notice?: { text: string; panel: string }
}
