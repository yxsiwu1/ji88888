import { useState, useEffect, useCallback, useRef } from 'react';
import { 
  Navbar, 
  HeroSection, 
  MarqueeSection, 
  SearchPanel, 
  HoldingsPanel, 
  DailyChangePanel,
  AIModal,
  FundDetailModal,
  AboutModal,
  LightRays
} from './components';
import { useScrollAnimation } from './hooks';
import { 
  HOT_FUND_CODES, 
  getBatchEstimates, 
  getFundEstimate, 
  searchFunds, 
  loadAllFunds,
  loadHoldings,
  saveHoldings,
  getMarketIndices,
  parseAlipayData,
  calculateHoldingsEstimate,
  getFundAccumulatedNav,
  getBatchNavUpdateStatus
} from './services';
import type { Fund, Holding, FundSearchResult, MarketIndex } from './types';

function App() {
  useScrollAnimation();
  
  const [funds, setFunds] = useState<Fund[]>([]);
  const [indices, setIndices] = useState<MarketIndex[]>([]);
  // 修复 1: 显式调用函数进行状态初始化
  const [holdings, setHoldings] = useState<Holding[]>(() => loadHoldings());
  const [searchTerm, setSearchTerm] = useState('');
  const [searchResults, setSearchResults] = useState<FundSearchResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isLoadingFunds, setIsLoadingFunds] = useState(true);
  const [lastUpdateTime, setLastUpdateTime] = useState<string | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);
  
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiContent, setAiContent] = useState('');
  const [aiTitle, setAiTitle] = useState('');

  const [detailModalOpen, setDetailModalOpen] = useState(false);
  const [selectedFundCode, setSelectedFundCode] = useState<string | null>(null);
  const [selectedFundName, setSelectedFundName] = useState<string>('');

  const [dailyChangeFund, setDailyChangeFund] = useState<Fund | FundSearchResult | null>(null);
  const [aboutModalOpen, setAboutModalOpen] = useState(false);
  
  // 修复 2: 明确定时器类型，避免 Node.js/Window 类型冲突
  const searchTimeoutRef = useRef<number | null>(null);

  useEffect(() => {
    saveHoldings(holdings);
  }, [holdings]);

  const loadIndices = useCallback(async () => {
    try {
      const data = await getMarketIndices();
      setIndices(data);
    } catch (error) {
      console.error('加载指数失败:', error);
    }
  }, []);

  const loadHotFunds = useCallback(async () => {
    try {
      setApiError(null);
      const estimates = await getBatchEstimates(HOT_FUND_CODES);
      
      if (estimates.length > 0) {
        const fundList = estimates.map((est, idx) => ({
          ...est,
          id: idx + 1,
        }));
        setFunds(fundList);
        setLastUpdateTime(new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
      }
    } catch (error) {
      setApiError('数据加载失败，请刷新页面重试');
    } finally {
      setIsLoadingFunds(false);
    }
  }, []);

  useEffect(() => {
    loadHotFunds();
    loadIndices();
    loadAllFunds();
  }, [loadHotFunds, loadIndices]);

  useEffect(() => {
    const loadNavStatus = async () => {
      if (holdings.length === 0) return;
      const needsUpdate = holdings.some(h => h.navUpdateDate === undefined);
      if (!needsUpdate) return;
      
      const codes = holdings.map(h => h.code);
      const navUpdateMap = await getBatchNavUpdateStatus(codes);
      
      setHoldings(prev => prev.map(h => {
        const status = navUpdateMap.get(h.code);
        if (status && h.navUpdateDate === undefined) {
          return {
            ...h,
            navUpdated: status.navUpdated,
            navUpdateGrowth: status.navUpdateGrowth,
            navUpdateDate: status.navUpdateDate,
          };
        }
        return h;
      }));
    };
    loadNavStatus();
  }, []);

  const updateHoldingsEstimate = async () => {
    if (holdings.length === 0) return;
    const codes = holdings.map(h => h.code);
    const estimates = await getBatchEstimates(codes);
    const estimateMap = new Map(estimates.map(e => [e.code, e]));
    
    setHoldings(prev => prev.map((h) => {
      const estimate = estimateMap.get(h.code);
      if (estimate) {
        return {
          ...h,
          nav: estimate.nav,
          estimate: estimate.estimate,
          growth: estimate.growth,
          updateTime: estimate.updateTime,
        };
      }
      return h;
    }));
  };

  const handleSearch = useCallback(async (keyword: string) => {
    setSearchTerm(keyword);
    if (searchTimeoutRef.current) window.clearTimeout(searchTimeoutRef.current);
    if (!keyword.trim()) {
      setSearchResults([]);
      setIsSearching(false);
      return;
    }
    setIsSearching(true);
    searchTimeoutRef.current = window.setTimeout(async () => {
      try {
        const results = await searchFunds(keyword, 15);
        setSearchResults(results);
      } catch (error) {
        setSearchResults([]);
      } finally {
        setIsSearching(false);
      }
    }, 300);
  }, []);

  const handleRefreshData = async () => {
    setIsLoadingFunds(true);
    await Promise.all([
      loadHotFunds(),
      loadIndices(),
      holdings.length > 0 ? updateHoldingsEstimate() : Promise.resolve()
    ]);
  };

  const addToHoldings = async (fund: Fund | FundSearchResult) => {
    if (!holdings.find(h => h.code === fund.code)) {
      const estimate = await getFundEstimate(fund.code);
      let accNav, accNavDate, syl_1m, syl_3m, syl_6m, syl_1y;
      let navUpdated, navUpdateGrowth, navUpdateDate;
      
      try {
        const accData = await getFundAccumulatedNav(fund.code);
        if (accData) {
          accNav = accData.accNav;
          accNavDate = accData.accNavDate ? new Date(accData.accNavDate).toISOString().slice(0, 10) : undefined;
          syl_1m = accData.syl_1m;
          syl_3m = accData.syl_3m;
          syl_6m = accData.syl_6m;
          syl_1y = accData.syl_1y;
        }
      } catch (e) { console.warn(e); }

      const newHolding: Holding = {
        id: Date.now(),
        code: fund.code,
        name: fund.name || estimate?.name || fund.code,
        nav: estimate?.nav || ('nav' in fund ? fund.nav : 0) || 0,
        estimate: estimate?.estimate || ('estimate' in fund ? fund.estimate : 0) || 0,
        growth: estimate?.growth || ('growth' in fund ? fund.growth : 0) || 0,
        updateTime: estimate?.updateTime || ('updateTime' in fund ? fund.updateTime : '--:--') || '--:--',
        shares: 1000,
        cost: estimate?.nav || ('nav' in fund ? fund.nav : 0) || 0,
        source: 'manual',
        accNav,
        accNavDate,
        syl_1m,
        syl_3m,
        syl_6m,
        syl_1y,
        navUpdated,
        navUpdateGrowth,
        navUpdateDate,
      };
      setHoldings([...holdings, newHolding]);
    }
  };

  const displayedFunds = searchTerm.trim() ? searchResults : funds;

  return (
    <div className="min-h-screen font-sans text-foreground relative">
      <div className="ascii-bg fixed inset-0 z-[-1] opacity-30"></div>
      <div className="bg-glow"></div>
      <LightRays />
      
      <AIModal isOpen={aiModalOpen} onClose={() => setAiModalOpen(false)} title={aiTitle} content={aiContent} loading={aiLoading} />
      <FundDetailModal isOpen={detailModalOpen} onClose={() => setDetailModalOpen(false)} fundCode={selectedFundCode} fundName={selectedFundName} />
      <AboutModal isOpen={aboutModalOpen} onClose={() => setAboutModalOpen(false)} />

      <Navbar onAboutClick={() => setAboutModalOpen(true)} />
      <HeroSection onAboutClick={() => setAboutModalOpen(true)} />
      <MarqueeSection indices={indices} holdings={holdings} onFundClick={(code, name) => { setSelectedFundCode(code); setSelectedFundName(name); setDetailModalOpen(true); }} />

      <section id="dashboard" className="max-w-7xl mx-auto px-4 py-20">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          <div className="lg:col-span-1 space-y-6">
            <SearchPanel 
              searchTerm={searchTerm} onSearch={handleSearch} isSearching={isSearching} 
              displayedFunds={displayedFunds} isLoadingFunds={isLoadingFunds} 
              lastUpdateTime={lastUpdateTime} apiError={apiError} 
              onAddHolding={addToHoldings} onAnalyzeFund={() => {}} 
              onFundClick={(code, name) => { setSelectedFundCode(code); setSelectedFundName(name); setDetailModalOpen(true); }}
            />
            <DailyChangePanel selectedFund={dailyChangeFund} onFundClick={() => {}} />
          </div>
          
          <HoldingsPanel 
            holdings={holdings} lastUpdateTime={lastUpdateTime}
            onAnalyzePortfolio={() => {}} onAnalyzeFund={() => {}}
            onRemoveHolding={(code) => setHoldings(holdings.filter(h => h.code !== code))}
            onUpdateShares={(code, s) => setHoldings(holdings.map(h => h.code === code ? { ...h, shares: parseFloat(s) || 0 } : h))}
            onUpdateCost={(code, c) => setHoldings(holdings.map(h => h.code === code ? { ...h, cost: parseFloat(c) || 0 } : h))}
            onUpdateAmount={() => {}} onImportAlipay={() => {}}
            onRefreshData={handleRefreshData}
            onFundClick={(fund) => setDailyChangeFund(fund)}
          />
        </div>
      </section>
      
      <footer className="border-t border-border py-8 text-center text-muted-foreground text-sm font-mono">
        <p>© 2026 CHORD DESIGN. 仅供学习参考使用.</p>
      </footer>
    </div>
  );
}

export default App;