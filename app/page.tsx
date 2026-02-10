'use client'

import { useState, useEffect, useCallback } from 'react'
import { callAIAgent, extractText } from '@/lib/aiAgent'
import {
  getSchedule,
  getScheduleLogs,
  pauseSchedule,
  resumeSchedule,
  triggerScheduleNow,
  createSchedule,
  deleteSchedule,
  cronToHuman,
  type Schedule,
  type ExecutionLog,
} from '@/lib/scheduler'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import { Label } from '@/components/ui/label'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Separator } from '@/components/ui/separator'
import {
  Loader2,
  RefreshCw,
  Send,
  ChevronDown,
  ChevronUp,
  AlertCircle,
  Copy,
  Trash2,
  Plus,
  Settings,
  X,
  Check,
  ArrowRight,
  Pencil,
} from 'lucide-react'
import { copyToClipboard } from '@/lib/clipboard'

const AGENT_ID = '698b6c6ad67f55d81e5a59ca'
const SCHEDULE_ID = '698b751eebe6fd87d1dcc0d0'

const DEFAULT_STOCKS = ['AAPL', 'MSFT', 'GOOGL', 'AMZN', 'TSLA']

const THEME_VARS = {
  '--background': '220 15% 97%',
  '--foreground': '220 20% 15%',
  '--card': '0 0% 100%',
  '--card-foreground': '220 20% 15%',
  '--popover': '0 0% 100%',
  '--popover-foreground': '220 20% 15%',
  '--primary': '220 75% 50%',
  '--primary-foreground': '0 0% 100%',
  '--secondary': '220 12% 92%',
  '--secondary-foreground': '220 20% 20%',
  '--accent': '160 65% 40%',
  '--accent-foreground': '0 0% 100%',
  '--destructive': '0 70% 50%',
  '--destructive-foreground': '0 0% 100%',
  '--muted': '220 10% 90%',
  '--muted-foreground': '220 12% 50%',
  '--border': '220 15% 88%',
  '--input': '220 12% 82%',
  '--ring': '220 75% 50%',
  '--radius': '0.125rem',
} as React.CSSProperties

const LS_STOCKS_KEY = 'stock_analysis_stocks'
const LS_EMAIL_KEY = 'stock_analysis_email'
const LS_HISTORY_KEY = 'stock_analysis_history'
const LS_LATEST_KEY = 'stock_analysis_latest'
const LS_SCHEDULE_ID_KEY = 'stock_analysis_schedule_id'

const TIMEZONE_OPTIONS = [
  'Asia/Kolkata',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'Europe/London',
  'Europe/Paris',
  'Europe/Berlin',
  'Asia/Tokyo',
  'Asia/Shanghai',
  'Australia/Sydney',
  'Pacific/Auckland',
]

interface AnalysisRecord {
  id: string
  date: string
  stocks: string[]
  content: string
  summary: string
}

function getFromLS(key: string, fallback: any): any {
  if (typeof window === 'undefined') return fallback
  try {
    const val = localStorage.getItem(key)
    return val ? JSON.parse(val) : fallback
  } catch {
    return fallback
  }
}

function setToLS(key: string, value: any) {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {}
}

// Simple markdown renderer
function MarkdownRenderer({ content }: { content: string }) {
  if (!content) return null

  const lines = content.split('\n')
  const elements: React.ReactNode[] = []
  let listItems: React.ReactNode[] = []
  let listType: 'ul' | 'ol' | null = null

  const flushList = () => {
    if (listItems.length > 0 && listType) {
      if (listType === 'ul') {
        elements.push(<ul key={`list-${elements.length}`} className="list-disc list-inside space-y-0.5 my-1 text-sm leading-relaxed">{listItems}</ul>)
      } else {
        elements.push(<ol key={`list-${elements.length}`} className="list-decimal list-inside space-y-0.5 my-1 text-sm leading-relaxed">{listItems}</ol>)
      }
      listItems = []
      listType = null
    }
  }

  const renderInline = (text: string): React.ReactNode[] => {
    const parts: React.ReactNode[] = []
    const regex = /(\*\*([^*]+)\*\*)|(`([^`]+)`)/g
    let lastIdx = 0
    let match: RegExpExecArray | null

    while ((match = regex.exec(text)) !== null) {
      if (match.index > lastIdx) {
        parts.push(colorizeText(text.slice(lastIdx, match.index), parts.length))
      }
      if (match[2]) {
        const boldText = match[2]
        const isBuy = boldText.toLowerCase() === 'buy'
        const isHold = boldText.toLowerCase() === 'hold'
        const isSell = boldText.toLowerCase() === 'sell'
        if (isBuy) {
          parts.push(<span key={`b-${parts.length}`} className="font-semibold text-emerald-600">{boldText}</span>)
        } else if (isSell) {
          parts.push(<span key={`b-${parts.length}`} className="font-semibold text-red-500">{boldText}</span>)
        } else if (isHold) {
          parts.push(<span key={`b-${parts.length}`} className="font-semibold text-amber-600">{boldText}</span>)
        } else {
          parts.push(<strong key={`b-${parts.length}`} className="font-semibold">{boldText}</strong>)
        }
      } else if (match[4]) {
        parts.push(<code key={`c-${parts.length}`} className="bg-muted px-1 py-0.5 text-xs font-mono">{match[4]}</code>)
      }
      lastIdx = match.index + match[0].length
    }

    if (lastIdx < text.length) {
      parts.push(colorizeText(text.slice(lastIdx), parts.length))
    }

    return parts.length > 0 ? parts : [text]
  }

  const colorizeText = (text: string, keyBase: number): React.ReactNode => {
    const priceChangeRegex = /([+-]?\$[\d,.]+\s*\([+-]?[\d.]+%\))/g
    const parts: React.ReactNode[] = []
    let lastIdx = 0
    let match: RegExpExecArray | null

    while ((match = priceChangeRegex.exec(text)) !== null) {
      if (match.index > lastIdx) {
        parts.push(<span key={`t-${keyBase}-${parts.length}`}>{text.slice(lastIdx, match.index)}</span>)
      }
      const isPositive = match[1].startsWith('+')
      parts.push(
        <span key={`pc-${keyBase}-${parts.length}`} className={isPositive ? 'text-emerald-600 font-medium' : 'text-red-500 font-medium'}>
          {match[1]}
        </span>
      )
      lastIdx = match.index + match[0].length
    }

    if (parts.length === 0) return <span key={`t-${keyBase}`}>{text}</span>
    if (lastIdx < text.length) {
      parts.push(<span key={`t-${keyBase}-end`}>{text.slice(lastIdx)}</span>)
    }
    return <>{parts}</>
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const trimmed = line.trim()

    if (trimmed === '---' || trimmed === '***' || trimmed === '___') {
      flushList()
      elements.push(<Separator key={`hr-${i}`} className="my-3" />)
      continue
    }

    if (trimmed.startsWith('#### ')) {
      flushList()
      elements.push(<h4 key={`h4-${i}`} className="text-sm font-semibold mt-3 mb-1">{renderInline(trimmed.slice(5))}</h4>)
      continue
    }
    if (trimmed.startsWith('### ')) {
      flushList()
      elements.push(<h3 key={`h3-${i}`} className="text-base font-semibold mt-4 mb-1.5">{renderInline(trimmed.slice(4))}</h3>)
      continue
    }
    if (trimmed.startsWith('## ')) {
      flushList()
      elements.push(<h2 key={`h2-${i}`} className="text-lg font-semibold mt-4 mb-2">{renderInline(trimmed.slice(3))}</h2>)
      continue
    }

    const bulletMatch = trimmed.match(/^[-*]\s+(.*)/)
    if (bulletMatch) {
      if (listType !== 'ul') flushList()
      listType = 'ul'
      listItems.push(<li key={`li-${i}`}>{renderInline(bulletMatch[1])}</li>)
      continue
    }

    const numMatch = trimmed.match(/^\d+\.\s+(.*)/)
    if (numMatch) {
      if (listType !== 'ol') flushList()
      listType = 'ol'
      listItems.push(<li key={`li-${i}`}>{renderInline(numMatch[1])}</li>)
      continue
    }

    flushList()

    if (trimmed === '') {
      elements.push(<div key={`sp-${i}`} className="h-1.5" />)
      continue
    }

    elements.push(<p key={`p-${i}`} className="text-sm leading-relaxed my-0.5">{renderInline(trimmed)}</p>)
  }

  flushList()

  return <div className="space-y-0">{elements}</div>
}

// Sidebar navigation items
type SidebarSection = 'dashboard' | 'settings' | 'history' | 'schedule'

function SidebarIcon({ section }: { section: SidebarSection }) {
  switch (section) {
    case 'dashboard':
      return (
        <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 3v18h18" /><path d="M18 17V9" /><path d="M13 17V5" /><path d="M8 17v-3" />
        </svg>
      )
    case 'settings':
      return <Settings className="w-4 h-4" />
    case 'history':
      return (
        <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" />
        </svg>
      )
    case 'schedule':
      return (
        <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="4" width="18" height="18" rx="2" ry="2" /><line x1="16" y1="2" x2="16" y2="6" /><line x1="8" y1="2" x2="8" y2="6" /><line x1="3" y1="10" x2="21" y2="10" />
        </svg>
      )
  }
}

const SIDEBAR_ITEMS: { id: SidebarSection; label: string }[] = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'settings', label: 'Portfolio Settings' },
  { id: 'history', label: 'Analysis History' },
  { id: 'schedule', label: 'Schedule' },
]

// Sample data for toggle
const SAMPLE_ANALYSIS = `### Market Overview
As of the latest data, the broader market is experiencing a mixed reaction today:
- **S&P 500**: Up by +0.25%
- **NASDAQ**: Up by +0.35%

Key economic indicators are suggesting a stable growth outlook, though investor sentiment remains cautious amid ongoing global economic concerns.

### Individual Stock Analysis

#### 1. **Apple Inc. (AAPL)**
- **Current Price**: $167.50
- **Day Change**: +$1.75 (+1.05%)
- **52-Week High/Low**: $198.23 / $124.17
- **Volume**: 45 million (vs. average of 52 million)
- **Market Cap**: $2.63 Trillion
- **P/E Ratio**: 28.4
- **EPS**: $5.91
- **Dividend Yield**: 0.54%

**Recent News & Sentiment**: Positive sentiment stemming from lasting supply chain improvements and strong iPhone sales.

**Technical Indicators**:
- **Support Level**: $165
- **Resistance Level**: $170
- **Moving Averages**: 50-day MA - $165, 200-day MA - $160
- **RSI**: 63 (Neutral-Bullish)

**Trend Direction**: Bullish.

**Recommendation**: **Buy** -- Given the positive growth outlook and a strong position in the market.

---

#### 2. **Microsoft Corporation (MSFT)**
- **Current Price**: $330.50
- **Day Change**: -$0.90 (-0.27%)
- **52-Week High/Low**: $365.00 / $231.74
- **Volume**: 26 million (vs. average of 31 million)
- **Market Cap**: $2.44 Trillion
- **P/E Ratio**: 35.5
- **EPS**: $9.31
- **Dividend Yield**: 0.88%

**Recommendation**: **Hold** -- While fundamentals remain strong, caution is advised due to current market fluctuations.

---

#### 3. **Alphabet Inc. (GOOGL)**
- **Current Price**: $139.80
- **Day Change**: +$1.10 (+0.79%)
- **Market Cap**: $1.75 Trillion
- **P/E Ratio**: 25.9

**Recommendation**: **Buy** -- The market's positive reaction to its strategic initiatives positions GOOGL well for future growth.

---

### Portfolio Summary
- **AAPL**: Buy based on strong fundamentals and growth potential.
- **MSFT**: Hold due to mixed sentiment and market volatility.
- **GOOGL**: Buy as a result of robust performance in key areas.

### Key Alerts
- Monitor upcoming earnings reports and any significant product launches in the tech sector.`

// Dashboard Screen
function DashboardScreen({
  stocks,
  latestAnalysis,
  latestDate,
  isLoading,
  onRunAnalysis,
  onViewHistory,
  useSample,
  statusMsg,
}: {
  stocks: string[]
  latestAnalysis: string
  latestDate: string
  isLoading: boolean
  onRunAnalysis: () => void
  onViewHistory: () => void
  useSample: boolean
  statusMsg: string
}) {
  const displayAnalysis = useSample ? SAMPLE_ANALYSIS : latestAnalysis
  const displayDate = useSample ? 'Feb 10, 2026 11:50 PM' : latestDate
  const displayStocks = stocks.length > 0 ? stocks : DEFAULT_STOCKS
  const [copiedReport, setCopiedReport] = useState(false)

  const handleCopy = async () => {
    if (displayAnalysis) {
      await copyToClipboard(displayAnalysis)
      setCopiedReport(true)
      setTimeout(() => setCopiedReport(false), 2000)
    }
  }

  return (
    <div className="space-y-4">
      {/* Portfolio Summary */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <Card className="border border-border">
          <CardContent className="pt-4 pb-3 px-4">
            <div className="text-xs text-muted-foreground font-medium uppercase tracking-wide">Tracked Stocks</div>
            <div className="text-2xl font-semibold mt-1">{displayStocks.length}</div>
            <div className="flex flex-wrap gap-1 mt-2">
              {displayStocks.map((s) => (
                <Badge key={s} variant="secondary" className="text-xs font-mono px-1.5 py-0">{s}</Badge>
              ))}
            </div>
          </CardContent>
        </Card>
        <Card className="border border-border">
          <CardContent className="pt-4 pb-3 px-4">
            <div className="text-xs text-muted-foreground font-medium uppercase tracking-wide">Last Analysis</div>
            <div className="text-sm font-medium mt-1">{displayDate || 'Never'}</div>
            <Badge variant={displayDate ? 'default' : 'secondary'} className="mt-2 text-xs">{displayDate ? 'Delivered' : 'Pending'}</Badge>
          </CardContent>
        </Card>
        <Card className="border border-border">
          <CardContent className="pt-4 pb-3 px-4">
            <div className="text-xs text-muted-foreground font-medium uppercase tracking-wide">Quick Actions</div>
            <div className="flex gap-2 mt-2">
              <Button size="sm" onClick={onRunAnalysis} disabled={isLoading} className="text-xs">
                {isLoading ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <RefreshCw className="w-3 h-3 mr-1" />}
                Run Now
              </Button>
              <Button size="sm" variant="outline" onClick={onViewHistory} className="text-xs">
                View History
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Status message */}
      {statusMsg && (
        <div className="flex items-center gap-2 px-3 py-2 bg-muted text-sm">
          {isLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <AlertCircle className="w-3 h-3" />}
          {statusMsg}
        </div>
      )}

      {/* Stock Ticker Strip */}
      <Card className="border border-border">
        <CardContent className="py-2.5 px-4">
          <div className="flex items-center gap-4 overflow-x-auto">
            <span className="text-xs text-muted-foreground font-medium whitespace-nowrap">Portfolio:</span>
            {displayStocks.map((s) => (
              <div key={s} className="flex items-center gap-1.5 whitespace-nowrap">
                <span className="text-xs font-mono font-semibold">{s}</span>
                {useSample && (
                  <span className={`text-xs font-mono ${s === 'MSFT' ? 'text-red-500' : 'text-emerald-600'}`}>
                    {s === 'AAPL' ? '+1.05%' : s === 'MSFT' ? '-0.27%' : s === 'GOOGL' ? '+0.79%' : s === 'AMZN' ? '+0.42%' : '+1.38%'}
                  </span>
                )}
                <Separator orientation="vertical" className="h-3" />
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Latest Analysis Preview */}
      <Card className="border border-border">
        <CardHeader className="pb-2 pt-3 px-4">
          <div className="flex items-center justify-between">
            <CardTitle className="text-sm font-semibold">Latest Analysis Report</CardTitle>
            {displayAnalysis && (
              <Button variant="ghost" size="sm" onClick={handleCopy} className="text-xs h-7 px-2">
                {copiedReport ? <Check className="w-3 h-3 mr-1" /> : <Copy className="w-3 h-3 mr-1" />}
                {copiedReport ? 'Copied' : 'Copy'}
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent className="px-4 pb-4">
          {displayAnalysis ? (
            <ScrollArea className="max-h-[500px]">
              <MarkdownRenderer content={displayAnalysis} />
            </ScrollArea>
          ) : (
            <div className="text-center py-10 text-muted-foreground">
              <div className="text-sm">No analysis report available yet.</div>
              <div className="text-xs mt-1">Click &quot;Run Now&quot; to generate your first stock analysis report.</div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

// Settings Screen
function SettingsScreen({
  stocks,
  email,
  onAddStock,
  onRemoveStock,
  onEmailChange,
  onSave,
  saveMsg,
  scheduleInfo,
}: {
  stocks: string[]
  email: string
  onAddStock: (s: string) => void
  onRemoveStock: (s: string) => void
  onEmailChange: (e: string) => void
  onSave: () => void
  saveMsg: string
  scheduleInfo: string
}) {
  const [newStock, setNewStock] = useState('')

  const handleAdd = () => {
    const sym = newStock.trim().toUpperCase()
    if (sym && !stocks.includes(sym)) {
      onAddStock(sym)
      setNewStock('')
    }
  }

  return (
    <div className="space-y-4 max-w-xl">
      <Card className="border border-border">
        <CardHeader className="pb-2 pt-3 px-4">
          <CardTitle className="text-sm font-semibold">Stock Symbols</CardTitle>
          <CardDescription className="text-xs">Add or remove stock tickers to include in your analysis report.</CardDescription>
        </CardHeader>
        <CardContent className="px-4 pb-4 space-y-3">
          <div className="flex gap-2">
            <Input
              value={newStock}
              onChange={(e) => setNewStock(e.target.value.toUpperCase())}
              placeholder="e.g. AAPL"
              className="text-sm font-mono h-8"
              onKeyDown={(e) => { if (e.key === 'Enter') handleAdd() }}
            />
            <Button size="sm" onClick={handleAdd} className="text-xs h-8">
              <Plus className="w-3 h-3 mr-1" /> Add
            </Button>
          </div>
          {stocks.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {stocks.map((s) => (
                <Badge key={s} variant="secondary" className="text-xs font-mono flex items-center gap-1 px-2 py-0.5">
                  {s}
                  <button onClick={() => onRemoveStock(s)} className="ml-0.5 hover:text-destructive">
                    <X className="w-3 h-3" />
                  </button>
                </Badge>
              ))}
            </div>
          ) : (
            <div className="text-xs text-muted-foreground">No stocks configured. Default stocks will be used: {DEFAULT_STOCKS.join(', ')}</div>
          )}
        </CardContent>
      </Card>

      <Card className="border border-border">
        <CardHeader className="pb-2 pt-3 px-4">
          <CardTitle className="text-sm font-semibold">Email Delivery</CardTitle>
          <CardDescription className="text-xs">Reports will be emailed to this address when triggered.</CardDescription>
        </CardHeader>
        <CardContent className="px-4 pb-4">
          <Input
            type="email"
            value={email}
            onChange={(e) => onEmailChange(e.target.value)}
            placeholder="your@email.com"
            className="text-sm h-8"
          />
        </CardContent>
      </Card>

      <Card className="border border-border">
        <CardHeader className="pb-2 pt-3 px-4">
          <CardTitle className="text-sm font-semibold">Schedule Info</CardTitle>
        </CardHeader>
        <CardContent className="px-4 pb-4">
          <div className="text-sm">{scheduleInfo || 'No schedule configured'}</div>
          <div className="text-xs text-muted-foreground mt-1">Manage schedule settings in the Schedule tab.</div>
        </CardContent>
      </Card>

      <div className="flex items-center gap-3">
        <Button onClick={onSave} size="sm" className="text-xs">
          <Check className="w-3 h-3 mr-1" /> Save Settings
        </Button>
        {saveMsg && <span className="text-xs text-emerald-600">{saveMsg}</span>}
      </div>
    </div>
  )
}

// History Screen
function HistoryScreen({
  history,
  onClearHistory,
  useSample,
}: {
  history: AnalysisRecord[]
  onClearHistory: () => void
  useSample: boolean
}) {
  const [expandedId, setExpandedId] = useState<string | null>(null)

  const displayHistory: AnalysisRecord[] = useSample
    ? [
        { id: 'sample-1', date: 'Feb 10, 2026 11:50 PM', stocks: ['AAPL', 'MSFT', 'GOOGL'], content: SAMPLE_ANALYSIS, summary: 'AAPL: Buy, MSFT: Hold, GOOGL: Buy' },
        { id: 'sample-2', date: 'Feb 9, 2026 11:50 PM', stocks: ['AAPL', 'MSFT', 'GOOGL'], content: 'Previous analysis report content...', summary: 'All stocks holding steady' },
        { id: 'sample-3', date: 'Feb 8, 2026 11:50 PM', stocks: ['AAPL', 'MSFT', 'GOOGL', 'TSLA'], content: 'Earlier analysis report content...', summary: 'TSLA volatile, others stable' },
      ]
    : history

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-semibold">Analysis History</h3>
          <p className="text-xs text-muted-foreground">{displayHistory.length} report{displayHistory.length !== 1 ? 's' : ''} stored locally</p>
        </div>
        {displayHistory.length > 0 && !useSample && (
          <Button variant="outline" size="sm" onClick={onClearHistory} className="text-xs h-7">
            <Trash2 className="w-3 h-3 mr-1" /> Clear History
          </Button>
        )}
      </div>

      {displayHistory.length === 0 ? (
        <Card className="border border-border">
          <CardContent className="py-10 text-center text-muted-foreground">
            <div className="text-sm">No analysis history yet.</div>
            <div className="text-xs mt-1">Run an analysis from the Dashboard to populate history.</div>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-2">
          {displayHistory.map((record) => (
            <Card key={record.id} className="border border-border">
              <CardContent className="py-3 px-4">
                <div className="flex items-center justify-between cursor-pointer" onClick={() => setExpandedId(expandedId === record.id ? null : record.id)}>
                  <div>
                    <div className="text-xs font-medium">{record.date}</div>
                    <div className="text-xs text-muted-foreground mt-0.5">
                      {Array.isArray(record.stocks) ? record.stocks.join(', ') : ''} -- {record.summary}
                    </div>
                  </div>
                  {expandedId === record.id ? <ChevronUp className="w-4 h-4 text-muted-foreground" /> : <ChevronDown className="w-4 h-4 text-muted-foreground" />}
                </div>
                {expandedId === record.id && (
                  <div className="mt-3 pt-3 border-t border-border">
                    <ScrollArea className="max-h-[400px]">
                      <MarkdownRenderer content={record.content} />
                    </ScrollArea>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}

// Schedule Screen
function ScheduleScreen({
  schedule,
  logs,
  scheduleLoading,
  scheduleError,
  onRefresh,
  onToggle,
  onTrigger,
  onUpdateSchedule,
  useSample,
}: {
  schedule: Schedule | null
  logs: ExecutionLog[]
  scheduleLoading: boolean
  scheduleError: string
  onRefresh: () => void
  onToggle: () => void
  onTrigger: () => void
  onUpdateSchedule: (hour: string, minute: string, timezone: string) => Promise<void>
  useSample: boolean
}) {
  const [expandedLogId, setExpandedLogId] = useState<string | null>(null)
  const [editMode, setEditMode] = useState(false)
  const [editHour, setEditHour] = useState('23')
  const [editMinute, setEditMinute] = useState('50')
  const [editTimezone, setEditTimezone] = useState('Asia/Kolkata')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [saveSuccess, setSaveSuccess] = useState('')

  const sampleSchedule: Partial<Schedule> = {
    is_active: true,
    cron_expression: '50 23 * * *',
    timezone: 'Asia/Kolkata',
    next_run_time: '2026-02-11T18:20:00Z',
    last_run_at: '2026-02-10T18:20:00Z',
    last_run_success: true,
  }

  const sampleLogs: Partial<ExecutionLog>[] = [
    { id: 'slog-1', executed_at: '2026-02-10T18:20:00Z', success: true, attempt: 1, max_attempts: 3, payload_message: 'Analyze stocks...', response_status: 200, error_message: null },
    { id: 'slog-2', executed_at: '2026-02-09T18:20:00Z', success: true, attempt: 1, max_attempts: 3, payload_message: 'Analyze stocks...', response_status: 200, error_message: null },
    { id: 'slog-3', executed_at: '2026-02-08T18:20:00Z', success: false, attempt: 3, max_attempts: 3, payload_message: 'Analyze stocks...', response_status: 500, error_message: 'Timeout error' },
  ]

  const displaySchedule = useSample ? sampleSchedule as Schedule : schedule
  const displayLogs = useSample ? sampleLogs as ExecutionLog[] : logs

  const handleEnterEditMode = () => {
    // Parse current cron expression to pre-fill fields
    const cron = displaySchedule?.cron_expression ?? '50 23 * * *'
    const parts = cron.split(' ')
    if (parts.length >= 2) {
      setEditMinute(parts[0])
      setEditHour(parts[1])
    } else {
      setEditMinute('50')
      setEditHour('23')
    }
    setEditTimezone(displaySchedule?.timezone ?? 'Asia/Kolkata')
    setSaveError('')
    setSaveSuccess('')
    setEditMode(true)
  }

  const handleCancelEdit = () => {
    setEditMode(false)
    setSaveError('')
    setSaveSuccess('')
  }

  const handleSave = async () => {
    // Validate inputs
    const hourNum = parseInt(editHour, 10)
    const minuteNum = parseInt(editMinute, 10)
    if (isNaN(hourNum) || hourNum < 0 || hourNum > 23) {
      setSaveError('Hour must be between 0 and 23')
      return
    }
    if (isNaN(minuteNum) || minuteNum < 0 || minuteNum > 59) {
      setSaveError('Minute must be between 0 and 59')
      return
    }
    if (!TIMEZONE_OPTIONS.includes(editTimezone)) {
      setSaveError('Please select a valid timezone')
      return
    }

    setSaving(true)
    setSaveError('')
    setSaveSuccess('')
    try {
      await onUpdateSchedule(String(hourNum), String(minuteNum), editTimezone)
      setSaveSuccess('Schedule updated successfully')
      setEditMode(false)
      setTimeout(() => setSaveSuccess(''), 4000)
    } catch (err) {
      setSaveError('Failed to update schedule')
    }
    setSaving(false)
  }

  return (
    <div className="space-y-4 max-w-xl">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">Schedule Management</h3>
        <div className="flex items-center gap-2">
          {!editMode && (
            <Button variant="outline" size="sm" onClick={handleEnterEditMode} disabled={scheduleLoading || useSample} className="text-xs h-7">
              <Pencil className="w-3 h-3 mr-1" /> Edit Schedule
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={onRefresh} disabled={scheduleLoading} className="text-xs h-7">
            {scheduleLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
          </Button>
        </div>
      </div>

      {scheduleError && (
        <div className="flex items-center gap-2 text-xs text-destructive bg-destructive/10 px-3 py-2">
          <AlertCircle className="w-3 h-3" /> {scheduleError}
        </div>
      )}

      {saveSuccess && (
        <div className="flex items-center gap-2 text-xs text-emerald-700 bg-emerald-50 px-3 py-2">
          <Check className="w-3 h-3" /> {saveSuccess}
        </div>
      )}

      {/* Edit Mode */}
      {editMode && (
        <Card className="border border-border border-l-4 border-l-primary">
          <CardHeader className="pb-2 pt-3 px-4">
            <CardTitle className="text-sm font-semibold">Edit Schedule</CardTitle>
            <CardDescription className="text-xs">Set the daily run time and timezone for your stock analysis.</CardDescription>
          </CardHeader>
          <CardContent className="px-4 pb-4 space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs text-muted-foreground font-medium">Hour (0-23)</Label>
                <Input
                  type="number"
                  min={0}
                  max={23}
                  value={editHour}
                  onChange={(e) => setEditHour(e.target.value)}
                  className="text-sm font-mono h-8 mt-1"
                  placeholder="23"
                />
              </div>
              <div>
                <Label className="text-xs text-muted-foreground font-medium">Minute (0-59)</Label>
                <Input
                  type="number"
                  min={0}
                  max={59}
                  value={editMinute}
                  onChange={(e) => setEditMinute(e.target.value)}
                  className="text-sm font-mono h-8 mt-1"
                  placeholder="50"
                />
              </div>
            </div>

            <div>
              <Label className="text-xs text-muted-foreground font-medium">Timezone</Label>
              <select
                value={editTimezone}
                onChange={(e) => setEditTimezone(e.target.value)}
                className="mt-1 w-full h-8 px-2 text-sm bg-background border border-input text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
              >
                {TIMEZONE_OPTIONS.map((tz) => (
                  <option key={tz} value={tz}>{tz}</option>
                ))}
              </select>
            </div>

            <div className="text-xs text-muted-foreground">
              Preview: Daily at {editHour.padStart(2, '0')}:{editMinute.padStart(2, '0')} ({editTimezone})
            </div>

            {saveError && (
              <div className="flex items-center gap-2 text-xs text-destructive">
                <AlertCircle className="w-3 h-3" /> {saveError}
              </div>
            )}

            <div className="flex items-center gap-2 pt-1">
              <Button size="sm" onClick={handleSave} disabled={saving} className="text-xs">
                {saving ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <Check className="w-3 h-3 mr-1" />}
                Save Schedule
              </Button>
              <Button size="sm" variant="outline" onClick={handleCancelEdit} disabled={saving} className="text-xs">
                Cancel
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Current Schedule Info */}
      <Card className="border border-border">
        <CardContent className="py-3 px-4 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-xs text-muted-foreground font-medium uppercase tracking-wide">Status</div>
              <div className="flex items-center gap-2 mt-1">
                <div className={`w-2 h-2 rounded-full ${displaySchedule?.is_active ? 'bg-emerald-500' : 'bg-muted-foreground'}`} />
                <span className="text-sm font-medium">{displaySchedule?.is_active ? 'Active' : 'Paused'}</span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Label className="text-xs text-muted-foreground">{displaySchedule?.is_active ? 'Active' : 'Paused'}</Label>
              <Switch
                checked={displaySchedule?.is_active ?? false}
                onCheckedChange={onToggle}
                disabled={scheduleLoading || useSample}
              />
            </div>
          </div>

          <Separator />

          <div className="grid grid-cols-2 gap-3">
            <div>
              <div className="text-xs text-muted-foreground font-medium uppercase tracking-wide">Schedule</div>
              <div className="text-sm mt-0.5">{displaySchedule?.cron_expression ? cronToHuman(displaySchedule.cron_expression) : 'Every day at 23:50'}</div>
              <div className="text-xs text-muted-foreground font-mono">{displaySchedule?.cron_expression ?? '50 23 * * *'}</div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground font-medium uppercase tracking-wide">Timezone</div>
              <div className="text-sm mt-0.5">{displaySchedule?.timezone ?? 'Asia/Kolkata'}</div>
            </div>
          </div>

          <Separator />

          <div className="grid grid-cols-2 gap-3">
            <div>
              <div className="text-xs text-muted-foreground font-medium uppercase tracking-wide">Next Run</div>
              <div className="text-sm mt-0.5">{displaySchedule?.next_run_time ? new Date(displaySchedule.next_run_time).toLocaleString() : '--'}</div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground font-medium uppercase tracking-wide">Last Run</div>
              <div className="text-sm mt-0.5">{displaySchedule?.last_run_at ? new Date(displaySchedule.last_run_at).toLocaleString() : '--'}</div>
              {displaySchedule?.last_run_success != null && (
                <Badge variant={displaySchedule.last_run_success ? 'default' : 'destructive'} className="text-xs mt-0.5">
                  {displaySchedule.last_run_success ? 'Success' : 'Failed'}
                </Badge>
              )}
            </div>
          </div>
        </CardContent>
        <CardFooter className="px-4 pb-3 pt-0">
          <Button size="sm" variant="outline" onClick={onTrigger} disabled={scheduleLoading || useSample} className="text-xs">
            <ArrowRight className="w-3 h-3 mr-1" /> Trigger Now
          </Button>
        </CardFooter>
      </Card>

      {/* Run History */}
      <Card className="border border-border">
        <CardHeader className="pb-2 pt-3 px-4">
          <CardTitle className="text-sm font-semibold">Run History</CardTitle>
        </CardHeader>
        <CardContent className="px-4 pb-4">
          {displayLogs.length === 0 ? (
            <div className="text-xs text-muted-foreground text-center py-4">No execution logs yet.</div>
          ) : (
            <div className="space-y-1.5">
              {displayLogs.map((log) => (
                <div key={log.id} className="border border-border p-2">
                  <div className="flex items-center justify-between cursor-pointer" onClick={() => setExpandedLogId(expandedLogId === log.id ? null : log.id)}>
                    <div className="flex items-center gap-2">
                      <div className={`w-1.5 h-1.5 rounded-full ${log.success ? 'bg-emerald-500' : 'bg-red-500'}`} />
                      <span className="text-xs">{log.executed_at ? new Date(log.executed_at).toLocaleString() : '--'}</span>
                      <Badge variant={log.success ? 'secondary' : 'destructive'} className="text-xs px-1 py-0">{log.success ? 'OK' : 'FAIL'}</Badge>
                    </div>
                    {expandedLogId === log.id ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                  </div>
                  {expandedLogId === log.id && (
                    <div className="mt-2 pt-2 border-t border-border text-xs space-y-1 text-muted-foreground">
                      <div>Attempt: {log.attempt ?? '--'}/{log.max_attempts ?? '--'}</div>
                      <div>Status Code: {log.response_status ?? '--'}</div>
                      {log.error_message && <div className="text-destructive">Error: {log.error_message}</div>}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

export default function Home() {
  // Navigation
  const [activeSection, setActiveSection] = useState<SidebarSection>('dashboard')

  // Sample data toggle
  const [useSample, setUseSample] = useState(false)

  // Portfolio state
  const [stocks, setStocks] = useState<string[]>([])
  const [email, setEmail] = useState('')
  const [latestAnalysis, setLatestAnalysis] = useState('')
  const [latestDate, setLatestDate] = useState('')
  const [history, setHistory] = useState<AnalysisRecord[]>([])

  // Agent state
  const [isLoading, setIsLoading] = useState(false)
  const [statusMsg, setStatusMsg] = useState('')
  const [activeAgentId, setActiveAgentId] = useState<string | null>(null)

  // Schedule state
  const [scheduleId, setScheduleId] = useState(SCHEDULE_ID)
  const [schedule, setSchedule] = useState<Schedule | null>(null)
  const [scheduleLogs, setScheduleLogs] = useState<ExecutionLog[]>([])
  const [scheduleLoading, setScheduleLoading] = useState(false)
  const [scheduleError, setScheduleError] = useState('')

  // Settings save message
  const [saveMsg, setSaveMsg] = useState('')

  // Sidebar mobile toggle
  const [sidebarOpen, setSidebarOpen] = useState(false)

  // Client-side time display
  const [currentTime, setCurrentTime] = useState('')

  // Load from localStorage on mount
  useEffect(() => {
    setStocks(getFromLS(LS_STOCKS_KEY, []))
    setEmail(getFromLS(LS_EMAIL_KEY, ''))
    setHistory(getFromLS(LS_HISTORY_KEY, []))
    const latest = getFromLS(LS_LATEST_KEY, null)
    if (latest) {
      setLatestAnalysis(latest.content || '')
      setLatestDate(latest.date || '')
    }
    const storedScheduleId = getFromLS(LS_SCHEDULE_ID_KEY, null)
    if (storedScheduleId && typeof storedScheduleId === 'string') {
      setScheduleId(storedScheduleId)
    }
    setCurrentTime(new Date().toLocaleString())
    const interval = setInterval(() => setCurrentTime(new Date().toLocaleString()), 60000)
    return () => clearInterval(interval)
  }, [])

  // Load schedule on mount
  useEffect(() => {
    fetchScheduleData()
  }, [scheduleId])

  const fetchScheduleData = useCallback(async () => {
    setScheduleLoading(true)
    setScheduleError('')
    try {
      const [scheduleRes, logsRes] = await Promise.all([
        getSchedule(scheduleId),
        getScheduleLogs(scheduleId, { limit: 10 }),
      ])
      if (scheduleRes.success && scheduleRes.schedule) {
        setSchedule(scheduleRes.schedule)
      } else {
        setScheduleError(scheduleRes.error || 'Failed to load schedule')
      }
      if (logsRes.success) {
        setScheduleLogs(Array.isArray(logsRes.executions) ? logsRes.executions : [])
      }
    } catch (err) {
      setScheduleError('Failed to load schedule data')
    }
    setScheduleLoading(false)
  }, [scheduleId])

  const handleToggleSchedule = useCallback(async () => {
    if (!schedule) return
    setScheduleLoading(true)
    setScheduleError('')
    const result = schedule.is_active
      ? await pauseSchedule(scheduleId)
      : await resumeSchedule(scheduleId)
    if (result.success) {
      setSchedule((prev) => prev ? { ...prev, is_active: !prev.is_active } : prev)
    } else {
      setScheduleError(result.error || 'Failed to toggle schedule')
    }
    setScheduleLoading(false)
  }, [schedule, scheduleId])

  const handleTriggerNow = useCallback(async () => {
    setScheduleLoading(true)
    setScheduleError('')
    const result = await triggerScheduleNow(scheduleId)
    if (result.success) {
      setScheduleError('')
      // Refresh logs after short delay
      setTimeout(() => fetchScheduleData(), 3000)
    } else {
      setScheduleError(result.error || 'Failed to trigger schedule')
    }
    setScheduleLoading(false)
  }, [fetchScheduleData, scheduleId])

  const handleUpdateSchedule = useCallback(async (hour: string, minute: string, timezone: string) => {
    setScheduleLoading(true)
    setScheduleError('')
    try {
      // Delete old schedule
      await deleteSchedule(scheduleId)
      // Create new schedule
      const newCron = `${minute} ${hour} * * *`
      const createResult = await createSchedule({
        agent_id: AGENT_ID,
        cron_expression: newCron,
        message: 'Run the daily stock analysis for all configured portfolio stocks. Analyze price movements, volume, news, and technical indicators. Generate a comprehensive morning report and send it via email.',
        timezone: timezone,
        max_retries: 2,
        retry_delay: 300,
      })
      if (createResult.success && createResult.schedule) {
        const newId = createResult.schedule.id
        setScheduleId(newId)
        setToLS(LS_SCHEDULE_ID_KEY, newId)
        setSchedule(createResult.schedule)
      } else {
        setScheduleError(createResult.error || 'Failed to create new schedule')
      }
    } catch (err) {
      setScheduleError('Failed to update schedule')
    }
    setScheduleLoading(false)
  }, [scheduleId])

  // Run analysis
  const handleRunAnalysis = useCallback(async () => {
    setIsLoading(true)
    setActiveAgentId(AGENT_ID)
    setStatusMsg('Running stock analysis...')

    const activeStocks = stocks.length > 0 ? stocks : DEFAULT_STOCKS
    const stockList = activeStocks.join(', ')
    let message = `Analyze the following stocks for my morning portfolio report: ${stockList}. Provide current price analysis, trend analysis, key metrics, and buy/hold/sell recommendations for each stock. Format as a comprehensive morning report.`
    if (email) {
      message += ` Also send this report via email to ${email}.`
    }

    try {
      const result = await callAIAgent(message, AGENT_ID)
      if (result.success) {
        const text = extractText(result.response)
        if (text) {
          const now = new Date()
          const dateStr = now.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })
          setLatestAnalysis(text)
          setLatestDate(dateStr)
          setToLS(LS_LATEST_KEY, { content: text, date: dateStr })

          // Extract summary
          const summaryMatch = text.match(/### Portfolio Summary([\s\S]*?)(?=###|$)/)
          const summary = summaryMatch ? summaryMatch[1].trim().split('\n').slice(0, 3).join('; ').replace(/[-*]/g, '').trim() : 'Analysis complete'

          const record: AnalysisRecord = {
            id: `report-${now.getTime()}`,
            date: dateStr,
            stocks: activeStocks,
            content: text,
            summary: summary.slice(0, 100),
          }
          const updatedHistory = [record, ...history].slice(0, 20)
          setHistory(updatedHistory)
          setToLS(LS_HISTORY_KEY, updatedHistory)

          setStatusMsg('Analysis complete.')
        } else {
          setStatusMsg('Analysis returned empty response.')
        }
      } else {
        setStatusMsg(`Analysis failed: ${result.error || 'Unknown error'}`)
      }
    } catch (err) {
      setStatusMsg('Network error during analysis.')
    }

    setIsLoading(false)
    setActiveAgentId(null)
    setTimeout(() => setStatusMsg(''), 5000)
  }, [stocks, email, history])

  // Settings handlers
  const handleAddStock = (s: string) => setStocks((prev) => [...prev, s])
  const handleRemoveStock = (s: string) => setStocks((prev) => prev.filter((x) => x !== s))
  const handleSaveSettings = () => {
    setToLS(LS_STOCKS_KEY, stocks)
    setToLS(LS_EMAIL_KEY, email)
    setSaveMsg('Settings saved!')
    setTimeout(() => setSaveMsg(''), 3000)
  }
  const handleClearHistory = () => {
    setHistory([])
    setToLS(LS_HISTORY_KEY, [])
  }

  // Compute scheduleInfo for SettingsScreen
  const scheduleInfo = schedule
    ? `${cronToHuman(schedule.cron_expression)} (${schedule.timezone})`
    : 'Daily at 23:50 (Asia/Kolkata)'

  return (
    <div style={THEME_VARS} className="min-h-screen bg-background text-foreground font-sans">
      {/* Mobile header */}
      <div className="md:hidden flex items-center justify-between px-4 py-2 border-b border-border bg-card">
        <button onClick={() => setSidebarOpen(!sidebarOpen)} className="p-1">
          <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 12h18M3 6h18M3 18h18" /></svg>
        </button>
        <span className="text-sm font-semibold">Stock Analysis</span>
        <div className="flex items-center gap-2">
          <Label className="text-xs text-muted-foreground">Sample</Label>
          <Switch checked={useSample} onCheckedChange={setUseSample} />
        </div>
      </div>

      <div className="flex h-screen md:h-screen">
        {/* Sidebar */}
        <aside className={`${sidebarOpen ? 'block' : 'hidden'} md:block w-56 flex-shrink-0 border-r border-border bg-card flex flex-col`}>
          <div className="px-4 py-3 border-b border-border">
            <div className="flex items-center gap-2">
              <svg className="w-5 h-5 text-primary" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 3v18h18" /><path d="M18 17V9" /><path d="M13 17V5" /><path d="M8 17v-3" />
              </svg>
              <span className="text-sm font-semibold">Stock Analysis</span>
            </div>
            <div className="text-xs text-muted-foreground mt-1">Daily Portfolio Reports</div>
          </div>

          <nav className="flex-1 py-2 px-2 space-y-0.5">
            {SIDEBAR_ITEMS.map((item) => (
              <button
                key={item.id}
                onClick={() => { setActiveSection(item.id); setSidebarOpen(false) }}
                className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium transition-colors ${activeSection === item.id ? 'bg-primary text-primary-foreground' : 'text-foreground hover:bg-muted'}`}
              >
                <SidebarIcon section={item.id} />
                {item.label}
              </button>
            ))}
          </nav>

          {/* Agent info */}
          <div className="px-3 py-3 border-t border-border">
            <div className="text-xs text-muted-foreground font-medium uppercase tracking-wide mb-1.5">Agent</div>
            <div className="flex items-center gap-2">
              <div className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${activeAgentId ? 'bg-amber-500 animate-pulse' : 'bg-emerald-500'}`} />
              <div className="min-w-0">
                <div className="text-xs font-medium truncate">Stock Analysis Agent</div>
                <div className="text-xs text-muted-foreground truncate">Perplexity sonar-pro</div>
              </div>
            </div>
            <div className="text-xs text-muted-foreground mt-1">
              {activeAgentId ? 'Processing...' : 'Ready'}
            </div>
          </div>

          {/* Sample toggle desktop */}
          <div className="hidden md:flex items-center gap-2 px-3 py-3 border-t border-border">
            <Switch checked={useSample} onCheckedChange={setUseSample} id="sample-toggle" />
            <Label htmlFor="sample-toggle" className="text-xs text-muted-foreground cursor-pointer">Sample Data</Label>
          </div>
        </aside>

        {/* Main content */}
        <main className="flex-1 flex flex-col min-w-0 overflow-hidden">
          {/* Header */}
          <header className="flex items-center justify-between px-4 py-2.5 border-b border-border bg-card flex-shrink-0">
            <div>
              <h1 className="text-sm font-semibold">{SIDEBAR_ITEMS.find((i) => i.id === activeSection)?.label ?? 'Dashboard'}</h1>
              <div className="text-xs text-muted-foreground">
                {currentTime ? `Last sync: ${currentTime}` : ''}
              </div>
            </div>
            {activeSection === 'dashboard' && (
              <Button size="sm" onClick={handleRunAnalysis} disabled={isLoading} className="text-xs h-7">
                {isLoading ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <Send className="w-3 h-3 mr-1" />}
                Run Analysis
              </Button>
            )}
          </header>

          {/* Content area */}
          <ScrollArea className="flex-1">
            <div className="p-4">
              {activeSection === 'dashboard' && (
                <DashboardScreen
                  stocks={stocks}
                  latestAnalysis={latestAnalysis}
                  latestDate={latestDate}
                  isLoading={isLoading}
                  onRunAnalysis={handleRunAnalysis}
                  onViewHistory={() => setActiveSection('history')}
                  useSample={useSample}
                  statusMsg={statusMsg}
                />
              )}
              {activeSection === 'settings' && (
                <SettingsScreen
                  stocks={stocks}
                  email={email}
                  onAddStock={handleAddStock}
                  onRemoveStock={handleRemoveStock}
                  onEmailChange={setEmail}
                  onSave={handleSaveSettings}
                  saveMsg={saveMsg}
                  scheduleInfo={scheduleInfo}
                />
              )}
              {activeSection === 'history' && (
                <HistoryScreen
                  history={history}
                  onClearHistory={handleClearHistory}
                  useSample={useSample}
                />
              )}
              {activeSection === 'schedule' && (
                <ScheduleScreen
                  schedule={schedule}
                  logs={scheduleLogs}
                  scheduleLoading={scheduleLoading}
                  scheduleError={scheduleError}
                  onRefresh={fetchScheduleData}
                  onToggle={handleToggleSchedule}
                  onTrigger={handleTriggerNow}
                  onUpdateSchedule={handleUpdateSchedule}
                  useSample={useSample}
                />
              )}
            </div>
          </ScrollArea>
        </main>
      </div>
    </div>
  )
}
