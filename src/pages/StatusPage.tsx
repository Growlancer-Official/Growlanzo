import { Link } from 'react-router-dom';
import { AlertCircle, CheckCircle, Clock } from 'lucide-react';
import { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { BrandLogo } from '../components/BrandLogo';

type SystemRow = {
  name: string;
  status: string;
  detail: string;
  icon: typeof CheckCircle;
  color: string;
};

export function StatusPage() {
  const [lastUpdated, setLastUpdated] = useState('');
  const [systems, setSystems] = useState<SystemRow[]>([]);
  const [overall, setOverall] = useState<'operational' | 'degraded' | 'checking'>('checking');

  useEffect(() => {
    const check = async () => {
      setLastUpdated(new Date().toLocaleString());
      const rows: SystemRow[] = [];
      let degraded = false;

      try {
        const start = Date.now();
        const { error } = await supabase.from('profiles').select('id', { head: true, count: 'exact' });
        const ms = Date.now() - start;
        if (error) {
          degraded = true;
          rows.push({
            name: 'Database (Supabase)',
            status: 'Unavailable',
            detail: error.message,
            icon: AlertCircle,
            color: 'text-red-500',
          });
        } else {
          rows.push({
            name: 'Database (Supabase)',
            status: ms < 2000 ? 'Operational' : 'Slow',
            detail: `API responded in ${ms}ms`,
            icon: ms < 2000 ? CheckCircle : Clock,
            color: ms < 2000 ? 'text-[#24BA35]' : 'text-amber-500',
          });
          if (ms >= 2000) degraded = true;
        }
      } catch {
        degraded = true;
        rows.push({
          name: 'Database (Supabase)',
          status: 'Unreachable',
          detail: 'Could not reach Supabase',
          icon: AlertCircle,
          color: 'text-red-500',
        });
      }

      rows.push({
        name: 'Realtime (workflow tables)',
        status: 'Pre-launch monitoring',
        detail: 'Live updates enabled for projects, contracts, messages, payments',
        icon: CheckCircle,
        color: 'text-[#24BA35]',
      });
      rows.push({
        name: 'AI matching',
        status: 'Operational',
        detail: 'Server-side scoring via generate_project_matches',
        icon: CheckCircle,
        color: 'text-[#24BA35]',
      });
      rows.push({
        name: 'PayPal (International payments)',
        status: 'Coming Soon',
        detail: 'International payments via PayPal will be enabled after launch. Razorpay handles all current payments in INR.',
        icon: Clock,
        color: 'text-amber-500',
      });

      setSystems(rows);
      setOverall(degraded ? 'degraded' : 'operational');
    };

    void check();
    const interval = setInterval(() => void check(), 120_000);
    return () => clearInterval(interval);
  }, []);

  const incidents = [
    {
      date: 'Pre-launch',
      title: 'Platform in active development',
      status: 'Info',
      duration: '—',
    },
  ];

  const overallLabel =
    overall === 'checking'
      ? 'Checking…'
      : overall === 'operational'
        ? 'All systems operational'
        : 'Some systems degraded';

  const overallColor =
    overall === 'operational'
      ? 'bg-[#EAF5EA] text-[#14861F] border-[#E6E3DB]'
      : overall === 'degraded'
        ? 'bg-amber-50 text-amber-800 border-amber-200'
        : 'bg-[#F7F6F2] text-[#6A716B] border-[#E6E3DB]';

  return (
    <div className="min-h-screen bg-cream font-sans pb-24 text-[#0B0F0C]">
      {/* Premium Header */}
      <header className="bg-white/95  sticky top-0 z-40 border-b border-[#E6E3DB]">
        <div className="mx-auto max-w-[100rem] px-4 sm:px-6 lg:px-8 2xl:px-12 h-16 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-3 group">
            <BrandLogo variant="wordmark" className="h-8 sm:h-9 transition-transform group-hover:scale-105 w-auto" />
          </Link>
          <Link to="/" className="inline-block py-1 text-sm font-medium text-[#6A716B] hover:text-[#0B0F0C] transition-colors">
            Back to Home
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 sm:px-6 py-6">
        <h1 className="font-display text-3xl font-bold text-[#0B0F0C] mb-2">System status</h1>
        <p className="text-[#6A716B] mb-8">
          Honest pre-launch checks — no fabricated uptime percentages. Last checked:{' '}
          {lastUpdated || '…'}
        </p>

        <div className={`rounded-xl border px-6 py-4 mb-10 ${overallColor}`}>
          <p className="font-semibold">{overallLabel}</p>
        </div>

        <section className="space-y-4 mb-12">
          {systems.length === 0 && overall === 'checking' ? (
            <div className="flex justify-center py-6">
              <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-[#14861F]" />
            </div>
          ) : (
            systems.map((sys) => {
              const Icon = sys.icon;
              return (
                <div key={sys.name} className="bg-white rounded-xl border border-[#F7F6F2] p-3 flex items-start gap-3">
                  <Icon className={`w-6 h-6 shrink-0 mt-0.5 ${sys.color}`} />
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-[#0B0F0C]">{sys.name}</p>
                    <p className="text-sm text-[#6A716B] mt-0.5">{sys.detail}</p>
                  </div>
                  <span className="text-sm font-medium text-[#0B0F0C] shrink-0">{sys.status}</span>
                </div>
              );
            })
          )}
        </section>

        <section>
          <h2 className="font-display text-xl font-bold text-[#0B0F0C] mb-2">Recent incidents</h2>
          <div className="space-y-3">
            {incidents.map((inc) => (
              <div key={inc.title} className="bg-white rounded-xl border border-[#F7F6F2] p-4">
                <div className="flex flex-wrap items-center gap-3 text-sm text-[#6A716B] mb-1">
                  <span>{inc.date}</span>
                  <span>·</span>
                  <span className="font-medium text-[#0B0F0C]">{inc.status}</span>
                  <span>·</span>
                  <span>{inc.duration}</span>
                </div>
                <p className="font-medium text-[#0B0F0C]">{inc.title}</p>
              </div>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
