import { useStore } from '@/app/store'
import { Mark } from '@/components/bits'
import { TopBar } from '@/components/TopBar'
import { Toaster } from '@/components/ui/sonner'
import { useRoute } from '@/lib/router'
import { AccountScreen } from '@/screens/Account'
import { Gate } from '@/screens/Gate'
import { GuideScreen } from '@/screens/Guide'
import { InvestScreen } from '@/screens/Invest'
import { VentureScreen } from '@/screens/Venture'
import { Who } from '@/screens/Who'

export default function App() {
  const { phase } = useStore()
  const route = useRoute()
  if (phase === 'boot') {
    return <div className="flex min-h-dvh items-center justify-center" role="status" aria-label="Opening Demo Day"><Mark className="size-12 animate-pulse" /></div>
  }
  if (phase === 'gate') return <Gate />
  return (
    <>
      <TopBar />
      {route.name === 'venture' ? <VentureScreen n={route.n} /> : route.name === 'invest' ? <><VentureScreen n={route.n} /><InvestScreen n={route.n} key={route.n} /></> : route.name === 'account' ? <AccountScreen /> : <GuideScreen />}
      <Who />
      <Toaster />
    </>
  )
}
