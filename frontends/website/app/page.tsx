import { notFound } from 'next/navigation'
import CustomerPortalHome from '@/components/portal/CustomerPortalHome'
import { getSiteConfig } from '@/lib/site-config'

export default async function Home() {
  const siteConfig = await getSiteConfig()
  if (!siteConfig.websiteEnabled) {
    notFound()
  }

  return <CustomerPortalHome config={siteConfig} />
}
