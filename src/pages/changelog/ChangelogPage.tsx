import { useEffect } from 'react'
import { Page, PageTitle } from '@/components/layout/AppShell'
import { ChangelogList } from '@/components/changelog/ChangelogList'
import { markChangelogSeen } from '@/components/changelog/WhatsNew'
import { CHANGELOG } from '@/data/changelog'

export default function ChangelogPage() {
  useEffect(() => markChangelogSeen(), [])
  return (
    <Page className="mx-auto max-w-2xl">
      <PageTitle title="Neuigkeiten der App" subtitle="Was sich in Command Zone geändert hat – das Neueste zuerst." />
      <ChangelogList entries={CHANGELOG} />
    </Page>
  )
}
