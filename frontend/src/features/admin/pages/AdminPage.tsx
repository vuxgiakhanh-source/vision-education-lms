'use client'
import { useContext } from 'react'
import { AdminContext } from '../services/workspace'
import type { Section } from '../types/admin'
import { Overview } from './Overview'
import { Accounts } from './Accounts'
import { Monitor } from './Monitor'
import { Security } from './Security'
import { Journal } from './Journal'
import { Configuration } from './Configuration'
import { Online } from './Online'
import { Operations } from './Operations'
import { TeacherArchivePage } from '../../teacher/archive/pages/TeacherArchivePage'

export function AdminPage({ section }: { section: Section }) {
    const { access, refresh } = useContext(AdminContext)!
    if (section === 'security') return access.root ? <Security refresh={refresh} /> : <p>Chỉ quản trị viên được xem mục Bảo mật.</p>
    return section === 'archive' ? (
        <TeacherArchivePage adminLayout refresh={refresh} />
    ) : section === 'overview' ? (
        <Overview root={access.root} refresh={refresh} />
    ) : section === 'online' ? (
        <Online refresh={refresh} />
    ) : section === 'operations' ? (
        <Operations refresh={refresh} />
    ) : section === 'monitor' ? (
        <Monitor refresh={refresh} />
    ) : section === 'accounts' ? (
        <Accounts access={access} refresh={refresh} />
    ) : section === 'journal' ? (
        <Journal root={access.root} refresh={refresh} />
    ) : (
        <Configuration />
    )
}
