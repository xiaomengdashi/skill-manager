import { Download, Eye, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { CLAWHUB_LIST_PAGE_SIZE } from "../../../../shared/catalog";
import type { CatalogDetail, CatalogRef, ClawHubItem, SkillsShSkill } from "../../../../shared/ipc";
import { call } from "../../api";
import { Markdown } from "../../components/Markdown";
import { Badge, Button, Callout, EmptyState, Modal, Spinner } from "../../components/ui";
import { describe, useStore, useT } from "../../store";
import { InstallDialog } from "./InstallDialog";

/** 选择器必须返回稳定引用：每次返回新的 [] 会让 zustand 判定状态一直在变，陷入无限重渲染。 */
const NONE: string[] = [];

interface Entry {
  id: string;
  title: string;
  subtitle: string;
  summary?: string;
  stats: string[];
  ref: CatalogRef;
}

const fromClawHub = (item: ClawHubItem, t: (key: string, params?: Record<string, number>) => string): Entry => ({
  id: `clawhub:${item.ownerHandle}/${item.slug}`,
  title: item.displayName || item.slug,
  subtitle: `${item.ownerHandle}/${item.slug}`,
  summary: item.summary,
  stats: [
    ...(item.stats?.downloads ? [t("stat.downloads", { count: item.stats.downloads })] : []),
    ...(item.stats?.stars ? [t("stat.stars", { count: item.stats.stars })] : []),
  ],
  ref: { catalog: "clawhub", owner: item.ownerHandle, slug: item.slug },
});

const fromSkillsSh = (item: SkillsShSkill, t: (key: string, params?: Record<string, number>) => string): Entry => ({
  id: `skillsh:${item.source}/${item.skillId}`,
  title: item.name || item.skillId,
  subtitle: `${item.source}/${item.skillId}`,
  stats: item.installs ? [t("stat.installs", { count: item.installs })] : [],
  ref: { catalog: "skillsh", source: item.source, skillId: item.skillId },
});

/** 结果列表 + 预览/安装。ClawHub 与 skills.sh 共用。 */
function Results({ entries, empty }: { entries: Entry[]; empty: string }) {
  const t = useT();
  const lang = useStore((state) => state.lang);
  const installedIds = useStore((state) => state.repos?.catalogInstalls ?? NONE);
  const run = useStore((state) => state.run);
  const [previewing, setPreviewing] = useState<{ entry: Entry; detail?: CatalogDetail; error?: string } | null>(null);
  const [installing, setInstalling] = useState<Entry | null>(null);

  async function preview(entry: Entry) {
    setPreviewing({ entry });
    try {
      const detail = await call("catalogs.detail", entry.ref);
      setPreviewing({ entry, detail });
    } catch (error) {
      setPreviewing({ entry, error: describe(lang, error) });
    }
  }

  const install = (entry: Entry) => (workspace?: string) => {
    const ref = entry.ref;
    const input = ref.catalog === "clawhub" ? { catalog: "clawhub" as const, owner: ref.owner, slug: ref.slug } : { catalog: "skillsh" as const, source: ref.source, skillId: ref.skillId };
    return run(() => call("catalogs.install", { ...input, ...(workspace ? { workspace } : {}) }), (value) => t("toast.installed", { name: value.name }), { refresh: true }).then(async (value) => {
      if (value) await useStore.getState().loadRepos().catch(() => undefined);
      return value;
    });
  };

  if (entries.length === 0) return <EmptyState title={empty} />;
  return (
    <>
      <ul className="catalog-list">
        {entries.map((entry) => {
          const installed = installedIds.includes(entry.id);
          return (
            <li key={entry.id} className="catalog-row">
              <div className="catalog-main">
                <div className="catalog-title">
                  <span>{entry.title}</span>
                  {installed && <Badge tone="ok">{t("status.installed")}</Badge>}
                </div>
                <div className="mono catalog-sub">{entry.subtitle}</div>
                {entry.summary && <p className="catalog-summary">{entry.summary}</p>}
                {entry.stats.length > 0 && (
                  <div className="catalog-stats num">
                    {entry.stats.map((stat) => (
                      <span key={stat}>{stat}</span>
                    ))}
                  </div>
                )}
              </div>
              <div className="catalog-actions">
                <Button size="sm" icon={<Eye size={14} />} onClick={() => void preview(entry)}>
                  {t("action.preview")}
                </Button>
                <Button size="sm" variant="primary" icon={<Download size={14} />} onClick={() => setInstalling(entry)}>
                  {t("action.install")}
                </Button>
              </div>
            </li>
          );
        })}
      </ul>

      {previewing && (
        <Modal
          open
          wide
          onOpenChange={(open) => !open && setPreviewing(null)}
          title={previewing.detail?.name ?? previewing.entry.title}
          description={previewing.detail?.description}
          footer={
            <>
              <Button variant="ghost" onClick={() => setPreviewing(null)}>
                {t("action.close")}
              </Button>
              <Button
                variant="primary"
                onClick={() => {
                  setInstalling(previewing.entry);
                  setPreviewing(null);
                }}
              >
                {t("action.install")}
              </Button>
            </>
          }
        >
          {previewing.error && <Callout tone="danger">{previewing.error}</Callout>}
          {!previewing.detail && !previewing.error && (
            <div className="inline-status">
              <Spinner /> {t("state.loading")}
            </div>
          )}
          {previewing.detail && <Markdown source={previewing.detail.body} />}
        </Modal>
      )}
      {installing && <InstallDialog title={t("install.title", { name: installing.title })} onClose={() => setInstalling(null)} install={install(installing)} />}
    </>
  );
}

function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (value: string) => void; placeholder: string }) {
  return (
    <div className="search search-wide">
      <Search size={15} />
      <input className="search-input" value={value} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} aria-label={placeholder} />
    </div>
  );
}

export function ClawHubTab() {
  const t = useT();
  const lang = useStore((state) => state.lang);
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<ClawHubItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        if (query.trim()) {
          const result = await call("catalogs.clawhubSearch", { q: query.trim(), limit: 30 });
          if (!cancelled) {
            setItems(result.results);
            setCursor(null);
          }
        } else {
          const page = await call("catalogs.clawhubList", { limit: CLAWHUB_LIST_PAGE_SIZE });
          if (!cancelled) {
            setItems(page.items);
            setCursor(page.nextCursor);
          }
        }
      } catch (caught) {
        if (!cancelled) setError(describe(lang, caught));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, query ? 350 : 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, lang]);

  async function more() {
    if (!cursor) return;
    setLoading(true);
    try {
      const page = await call("catalogs.clawhubList", { limit: CLAWHUB_LIST_PAGE_SIZE, cursor });
      setItems((current) => [...current, ...page.items]);
      setCursor(page.nextCursor);
    } catch (caught) {
      setError(describe(lang, caught));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="discover-body">
      <SearchBox value={query} onChange={setQuery} placeholder={t("discover.searchClawhub")} />
      {error && <Callout tone="danger">{error}</Callout>}
      <Results entries={items.map((item) => fromClawHub(item, t as never))} empty={loading ? t("state.loading") : t("discover.noResults")} />
      {loading && items.length > 0 && (
        <div className="inline-status">
          <Spinner /> {t("state.loading")}
        </div>
      )}
      {cursor && !loading && (
        <div style={{ textAlign: "center", padding: 12 }}>
          <Button onClick={() => void more()}>{t("action.loadMore")}</Button>
        </div>
      )}
    </div>
  );
}

export function SkillsShTab() {
  const t = useT();
  const lang = useStore((state) => state.lang);
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<SkillsShSkill[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setItems([]);
      setError(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const result = await call("catalogs.skillsShSearch", { q });
        if (!cancelled) setItems(result.skills);
      } catch (caught) {
        if (!cancelled) setError(describe(lang, caught));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, lang]);

  return (
    <div className="discover-body">
      <SearchBox value={query} onChange={setQuery} placeholder={t("discover.searchSkillsSh")} />
      {error && <Callout tone="danger">{error}</Callout>}
      {!query.trim() ? (
        <EmptyState title={t("discover.skillsShIdle")}>{t("discover.skillsShIdleHint")}</EmptyState>
      ) : (
        <Results entries={items.map((item) => fromSkillsSh(item, t as never))} empty={loading ? t("state.loading") : t("discover.noResults")} />
      )}
    </div>
  );
}
