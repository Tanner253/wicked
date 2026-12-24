import type { Metadata, Viewport } from 'next'
import { Bricolage_Grotesque, JetBrains_Mono } from 'next/font/google'
import { JohnCorner } from '@/components/john/JohnCorner'
import { DemoBar } from '@/components/site/DemoBar'
import { Intro } from '@/components/site/Intro'
import { LiveBar } from '@/components/site/LiveBar'
import { PracticeStrip } from '@/components/site/PracticeStrip'
import { RoundShow } from '@/components/site/RoundShow'
import { ShareSheet } from '@/components/site/ShareX'
import { SiteOnly } from '@/components/site/SiteOnly'
import { TabClock } from '@/components/site/TabClock'
import { WalletAlerts } from '@/components/site/WalletAlerts'
import { IS_LIVE, LAUNCHED, LIVE_TOKEN, PRACTICE_RUN } from '@/live/public'
import { SiteFooter } from '@/components/site/SiteFooter'
import { SiteHeader } from '@/components/site/SiteHeader'
import { SITE_URL } from '@/lib/site'
import './globals.css'

const bricolage = Bricolage_Grotesque({ variable: '--font-bricolage', subsets: ['latin'], axes: ['opsz', 'wdth'] })
const jetbrains = JetBrains_Mono({ variable: '--font-jetbrains', subsets: ['latin'] })


const title = 'Wicked: the holders who are down the most get paid'
const description = `Trading fees fill a pot, and it pays SOL to the holders furthest below their average buy, if they never sold or sent.${
  PRACTICE_RUN ? ` Practice run on another project’s coin ($${LIVE_TOKEN?.ticker}). Not $WICK. Do not buy.` : IS_LIVE ? '' : ' Demo: simulated tokens on the real rules.'
}`

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: title, template: '%s · Wicked' },
  description,
  applicationName: 'Wicked',
  openGraph: { title, description, type: 'website', siteName: 'Wicked' },
  twitter: { card: 'summary_large_image', title, description },
}

export const viewport: Viewport = {
  themeColor: '#18181a',
  colorScheme: 'dark',
}

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="en" className={`${bricolage.variable} ${jetbrains.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col font-sans">
        <SiteOnly>
          <Intro />
          <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded focus:bg-ink focus:px-3 focus:py-2 focus:text-abyss">
            Skip to content
          </a>
          {PRACTICE_RUN ? (
            <>
              {/* The header sticks to the top; here the warning sticks with it. */}
              <div className="sticky top-0 z-40">
                <PracticeStrip />
                <SiteHeader />
              </div>
              <LiveBar />
            </>
          ) : (
            <>
              {IS_LIVE ? <LiveBar /> : <DemoBar />}
              <SiteHeader />
            </>
          )}
        </SiteOnly>
        <main id="main" className="flex-1">
          {children}
        </main>
        <SiteOnly>
          <SiteFooter />
          {LAUNCHED && <RoundShow />}
          <ShareSheet />
          {LAUNCHED && <TabClock />}
          {LAUNCHED && <WalletAlerts />}
          <JohnCorner />
        </SiteOnly>
      </body>
    </html>
  )
}
