'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import {
  Activity,
  ArrowRight,
  ExternalLink,
  ShieldCheck,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';

interface Opportunity {
  id: string;
  pair: string;
  buy_exchange: string;
  buy_price: number;
  sell_exchange: string;
  sell_price: number;
  network: string;
  withdrawal_fee_usd: number;
  max_liquidity_usd: number;
  net_profit_usd: number;
  net_profit_pct: number;
  deposit_open: boolean;
  withdrawal_open: boolean;
  updated_at: string;
}

interface ExchangeHealth {
  exchange: string;
  status: string;
  latency_ms: number;
  last_ping: string;
}

export default function ArbitrageDashboard() {
  const [opportunities, setOpportunities] = useState<Opportunity[]>([]);
  const [health, setHealth] = useState<ExchangeHealth[]>([]);
  const [selectedDeal, setSelectedDeal] = useState<Opportunity | null>(null);
  const [minProfitUsd, setMinProfitUsd] = useState<number>(0);
  const [fastNetworksOnly, setFastNetworksOnly] = useState<boolean>(false);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(false);
  const [isConnected, setIsConnected] = useState<boolean>(false);

  // Subtle audio ping when a new high-value deal arrives
  const playPing = () => {
    if (!soundEnabled || typeof window === 'undefined') return;
    try {
      const ctx = new AudioContext();
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      osc.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.12);
    } catch {
      // Ignore browser autoplay restrictions until user clicks
    }
  };

  useEffect(() => {
    // 1. Initial Fetch
    const loadInitialData = async () => {
      const { data: ops } = await supabase
        .from('opportunities')
        .select('*')
        .order('net_profit_usd', { ascending: false });
      if (ops) setOpportunities(ops);

      const { data: exHealth } = await supabase
        .from('exchange_health')
        .select('*')
        .order('exchange', { ascending: true });
      if (exHealth) setHealth(exHealth);
    };

    loadInitialData();

    // 2. Subscribe to Live Realtime Updates
    const channel = supabase
      .channel('terminal-realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'opportunities' },
        (payload) => {
          if (payload.eventType === 'DELETE') {
            setOpportunities((prev) => prev.filter((item) => item.id !== payload.old.id));
            setSelectedDeal((curr) => (curr?.id === payload.old.id ? null : curr));
          } else {
            const updated = payload.new as Opportunity;
            if (payload.eventType === 'INSERT') playPing();

            setOpportunities((prev) => {
              const exists = prev.some((item) => item.id === updated.id);
              const next = exists
                ? prev.map((item) => (item.id === updated.id ? updated : item))
                : [updated, ...prev];
              return next.sort((a, b) => b.net_profit_usd - a.net_profit_usd);
            });

            setSelectedDeal((curr) => (curr?.id === updated.id ? updated : curr));
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'exchange_health' },
        (payload) => {
          const updatedEx = payload.new as ExchangeHealth;
          setHealth((prev) => {
            const exists = prev.some((e) => e.exchange === updatedEx.exchange);
            const next = exists
              ? prev.map((e) => (e.exchange === updatedEx.exchange ? updatedEx : e))
              : [...prev, updatedEx];
            return next.sort((a, b) => a.exchange.localeCompare(b.exchange));
          });
        }
      )
      .subscribe((status) => {
        setIsConnected(status === 'SUBSCRIBED');
      });

    return () => {
      supabase.removeChannel(channel);
    };
  }, [soundEnabled]);

  const fastNetworks = ['SOL', 'TRC20', 'BEP20', 'TON', 'POLYGON', 'DEFAULT'];

  const filteredDeals = opportunities.filter((op) => {
    if (op.net_profit_usd < minProfitUsd) return false;
    if (fastNetworksOnly && !fastNetworks.includes(op.network.toUpperCase())) return false;
    return true;
  });

  const getSpotUrl = (exchange: string, pair: string) => {
    const [base, quote] = pair.split('/');
    const map: Record<string, string> = {
      mexc: `https://www.mexc.com/exchange/${base}_${quote}`,
      gate: `https://www.gate.io/trade/${base}_${quote}`,
      kucoin: `https://www.kucoin.com/trade/${base}-${quote}`,
      binance: `https://www.binance.com/en/trade/${base}_{quote}?type=spot`,
      bybit: `https://www.bybit.com/en/trade/spot/${base}/${quote}`,
      bitget: `https://www.bitget.com/spot/${base}${quote}`,
      htx: `https://www.htx.com/trade/${base.toLowerCase()}_${quote.toLowerCase()}`,
      coinex: `https://www.coinex.com/en/exchange/${base.toLowerCase()}-{quote.toLowerCase()}`,
    };
    return map[exchange.toLowerCase()] || '#';
  };

  return (
    <div className="min-h-screen bg-[#0B0E14] text-slate-100">
      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-30 border-b border-[#232A38] bg-[#0B0E14]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-6 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#00B0FF]/15 text-[#00B0FF]">
              <Activity className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold tracking-tight text-white">ARBI TERMINAL</h1>
              <div className="flex items-center gap-2 text-xs">
                <span
                  className={`inline-block h-2 w-2 rounded-full ${
                    isConnected ? 'bg-[#00E676] animate-pulse' : 'bg-amber-400'
                  }`}
                />
                <span className="text-slate-400">
                  {isConnected ? 'Live Stream Active' : 'Connecting...'}
                </span>
              </div>
            </div>
          </div>

          {/* Live Exchange Latency Pills */}
          <div className="flex flex-wrap items-center gap-2">
            {health.map((ex) => (
              <div
                key={ex.exchange}
                className="flex items-center gap-2 rounded-lg border border-[#232A38] bg-[#151A23] px-3 py-1.5 text-xs"
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    ex.status === 'ONLINE' ? 'bg-[#00E676]' : 'bg-[#FF5252]'
                  }`}
                />
                <span className="font-semibold uppercase text-slate-200">{ex.exchange}</span>
                <span className="font-mono text-slate-400">{ex.latency_ms}ms</span>
              </div>
            ))}

            <button
              onClick={() => setSoundEnabled(!soundEnabled)}
              className="ml-2 rounded-lg border border-[#232A38] bg-[#151A23] p-2 text-slate-300 transition hover:border-[#00B0FF] hover:text-white"
              title={soundEnabled ? 'Mute Audio Alerts' : 'Enable Audio Alerts'}
            >
              {soundEnabled ? (
                <Volume2 className="h-4 w-4 text-[#00E676]" />
              ) : (
                <VolumeX className="h-4 w-4 text-slate-500" />
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-7xl space-y-5 px-6 py-6">
        {/* Filter Bar */}
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#232A38] bg-[#151A23] p-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-1 text-xs font-medium uppercase tracking-wider text-slate-400">
              Min Net Profit:
            </span>
            {[
              { label: 'All Deals', val: 0 },
              { label: '> $0.50', val: 0.5 },
              { label: '> $2.00', val: 2.0 },
              { label: '> $5.00', val: 5.0 },
            ].map((pill) => (
              <button
                key={pill.val}
                onClick={() => setMinProfitUsd(pill.val)}
                className={`rounded-lg px-3 py-1.5 font-mono text-xs transition ${
                  minProfitUsd === pill.val
                    ? 'bg-[#00B0FF] font-bold text-slate-950'
                    : 'bg-[#0B0E14] text-slate-300 hover:bg-slate-800'
                }`}
              >
                {pill.label}
              </button>
            ))}
          </div>

          <label className="flex cursor-pointer items-center gap-2.5 text-xs font-medium text-slate-300">
            <input
              type="checkbox"
              checked={fastNetworksOnly}
              onChange={(e) => setFastNetworksOnly(e.target.checked)}
              className="h-4 w-4 rounded accent-[#00B0FF]"
            />
            Fast Networks Only (SOL, TRC20, BEP20, TON)
          </label>
        </div>

        {/* Live Opportunity Table */}
        <div className="overflow-hidden rounded-xl border border-[#232A38] bg-[#151A23]">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#232A38] bg-[#0B0E14]/50 text-xs uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="px-5 py-3.5">Pair</th>
                  <th className="px-5 py-3.5">Buy Route</th>
                  <th className="px-5 py-3.5">Sell Route</th>
                  <th className="px-5 py-3.5">Network & Fee</th>
                  <th className="px-5 py-3.5">Wallets</th>
                  <th className="px-5 py-3.5">True Net Profit</th>
                  <th className="px-5 py-3.5 text-right">Execution</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#232A38]">
                {filteredDeals.map((op) => (
                  <tr key={op.id} className="transition hover:bg-[#1B2230]">
                    <td className="px-5 py-4 font-mono font-bold text-white">{op.pair}</td>
                    <td className="px-5 py-4">
                      <span className="font-semibold uppercase text-slate-200">
                        {op.buy_exchange}
                      </span>
                      <div className="font-mono text-xs text-slate-400">
                        @ ${Number(op.buy_price).toFixed(5)}
                      </div>
                    </td>
                    <td className="px-5 py-4">
                      <span className="font-semibold uppercase text-slate-200">
                        {op.sell_exchange}
                      </span>
                      <div className="font-mono text-xs text-slate-400">
                        @ ${Number(op.sell_price).toFixed(5)}
                      </div>
                    </td>
                    <td className="px-5 py-4 font-mono text-xs">
                      <span className="rounded-md bg-[#0B0E14] px-2.5 py-1 text-[#00B0FF]">
                        {op.network}
                      </span>
                      <span className="ml-2 text-slate-400">
                        (-${Number(op.withdrawal_fee_usd).toFixed(2)})
                      </span>
                    </td>
                    <td className="px-5 py-4">
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#00E676]">
                        <ShieldCheck className="h-4 w-4" /> OPEN
                      </span>
                    </td>
                    <td className="px-5 py-4">
                      <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#00E676]/15 px-3 py-1 font-mono text-sm font-bold text-[#00E676]">
                        +${Number(op.net_profit_usd).toFixed(2)} (
                        +{Number(op.net_profit_pct).toFixed(2)}%)
                      </span>
                    </td>
                    <td className="px-5 py-4 text-right">
                      <button
                        onClick={() => setSelectedDeal(op)}
                        className="rounded-lg border border-[#00B0FF]/40 bg-[#00B0FF]/10 px-3.5 py-1.5 text-xs font-semibold text-[#00B0FF] transition hover:bg-[#00B0FF] hover:text-slate-950"
                      >
                        Inspect
                      </button>
                    </td>
                  </tr>
                ))}

                {filteredDeals.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-5 py-14 text-center text-slate-400">
                      Scanning exchanges in real time... No deals currently match your filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </main>

      {/* Slide-Over Deal Execution Drawer */}
      {selectedDeal && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-xs">
          <div className="flex h-full w-full max-w-md flex-col justify-between border-l border-[#232A38] bg-[#151A23] p-6 shadow-2xl">
            <div className="space-y-6">
              <div className="flex items-center justify-between border-b border-[#232A38] pb-4">
                <div>
                  <span className="text-xs font-semibold uppercase tracking-wider text-[#00B0FF]">
                    Deal Execution Sheet
                  </span>
                  <h2 className="font-mono text-2xl font-bold text-white">{selectedDeal.pair}</h2>
                </div>
                <button
                  onClick={() => setSelectedDeal(null)}
                  className="rounded-lg bg-[#0B0E14] p-2 text-slate-400 transition hover:text-white"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {/* Route Visual */}
              <div className="flex items-center justify-between rounded-xl border border-[#232A38] bg-[#0B0E14] p-4">
                <div>
                  <div className="text-xs text-slate-400">BUY ON</div>
                  <div className="text-base font-bold uppercase text-white">
                    {selectedDeal.buy_exchange}
                  </div>
                  <div className="font-mono text-xs text-[#00E676]">
                    ${Number(selectedDeal.buy_price).toFixed(5)}
                  </div>
                </div>
                <ArrowRight className="h-5 w-5 text-slate-500" />
                <div className="text-right">
                  <div className="text-xs text-slate-400">SELL ON</div>
                  <div className="text-base font-bold uppercase text-white">
                    {selectedDeal.sell_exchange}
                  </div>
                  <div className="font-mono text-xs text-[#00B0FF]">
                    ${Number(selectedDeal.sell_price).toFixed(5)}
                  </div>
                </div>
              </div>

              {/* Exact Order-Book Simulated Breakdown */}
              <div className="space-y-3 rounded-xl border border-[#232A38] bg-[#0B0E14] p-4 font-mono text-xs">
                <div className="flex justify-between text-slate-400">
                  <span>Simulated Trade Capital</span>
                  <span className="text-white">
                    ${Number(selectedDeal.max_liquidity_usd).toFixed(2)}
                  </span>
                </div>
                <div className="flex justify-between text-slate-400">
                  <span>Transfer Network</span>
                  <span className="text-[#00B0FF]">{selectedDeal.network}</span>
                </div>
                <div className="flex justify-between text-slate-400">
                  <span>Network Withdrawal Fee</span>
                  <span className="text-[#FF5252]">
                    -${Number(selectedDeal.withdrawal_fee_usd).toFixed(2)}
                  </span>
                </div>
                <div className="flex justify-between text-slate-400">
                  <span>Wallet Status</span>
                  <span className="text-[#00E676]">DEPOSIT & WITHDRAW OPEN</span>
                </div>
                <div className="flex justify-between border-t border-[#232A38] pt-3 text-base font-bold">
                  <span className="text-slate-200">True Net Profit</span>
                  <span className="text-[#00E676]">
                    +${Number(selectedDeal.net_profit_usd).toFixed(2)} (
                    +{Number(selectedDeal.net_profit_pct).toFixed(2)}%)
                  </span>
                </div>
              </div>
            </div>

            {/* One-Click Direct Spot Links */}
            <div className="space-y-3 pt-4">
              <a
                href={getSpotUrl(selectedDeal.buy_exchange, selectedDeal.pair)}
                target="_blank"
                rel="noreferrer"
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#00E676] py-3.5 text-sm font-bold uppercase tracking-wide text-slate-950 transition hover:opacity-90"
              >
                1. Buy on {selectedDeal.buy_exchange} <ExternalLink className="h-4 w-4" />
              </a>
              <a
                href={getSpotUrl(selectedDeal.sell_exchange, selectedDeal.pair)}
                target="_blank"
                rel="noreferrer"
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#00B0FF] py-3.5 text-sm font-bold uppercase tracking-wide text-slate-950 transition hover:opacity-90"
              >
                2. Sell on {selectedDeal.sell_exchange} <ExternalLink className="h-4 w-4" />
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}