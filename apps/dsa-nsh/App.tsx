import { mount, setColorScheme } from "nsh";
import { Head } from "nsh/web";
import { initApiBaseUrl } from "./src/api/client";
import { GoogleShell } from "./src/components/GoogleShell";
import { AlertsScreen } from "./src/screens/AlertsScreen";
import { PortfolioScreen } from "./src/screens/PortfolioScreen";
import { ReportsScreen } from "./src/screens/ReportsScreen";
import { ScreeningScreen } from "./src/screens/ScreeningScreen";
import { SettingsScreen } from "./src/screens/SettingsScreen";
import { WatchlistScreen } from "./src/screens/WatchlistScreen";
import {
  activeTab,
  getPageTitleForTab,
  initPrincipalBaseline,
  initUrlRouting,
  refreshDashboardAll,
} from "./src/state/appStore";

function App() {
  setColorScheme("dark");
  initUrlRouting();

  void (async () => {
    await initApiBaseUrl();
    await initPrincipalBaseline();
    await refreshDashboardAll();
  })();

  return (
    <>
      <Head
        title={getPageTitleForTab(activeTab())}
        description="观星投研 — 跨市场持仓管理与 AI 股票分析工作台"
        lang="zh-CN"
      />
      <GoogleShell>
        <>
          <If when={activeTab() === "screening"}>
            <ScreeningScreen />
          </If>
          <If when={activeTab() === "watchlist"}>
            <WatchlistScreen />
          </If>
          <If when={activeTab() === "portfolio"}>
            <PortfolioScreen />
          </If>
          <If when={activeTab() === "reports"}>
            <ReportsScreen />
          </If>
          <If when={activeTab() === "alerts"}>
            <AlertsScreen />
          </If>
          <If when={activeTab() === "settings"}>
            <SettingsScreen />
          </If>
        </>
      </GoogleShell>
    </>
  );
}

mount(App);
