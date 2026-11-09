import { Segmented } from "../../components/ui";
import { useStore, useT, type DiscoverTab } from "../../store";
import { ClawHubTab, SkillsShTab } from "./CatalogTabs";
import { ReposTab } from "./Repos";

export function Discover({ tab }: { tab: DiscoverTab }) {
  const t = useT();
  const go = useStore((state) => state.go);
  return (
    <div className="page">
      <header className="page-head">
        <div className="page-title">
          <h1>{t("nav.discover")}</h1>
        </div>
        <Segmented<DiscoverTab>
          label={t("nav.discover")}
          value={tab}
          onChange={(next) => go({ page: "discover", tab: next })}
          options={[
            { value: "clawhub", label: "ClawHub" },
            { value: "skillssh", label: "skills.sh" },
            { value: "repos", label: t("discover.repos") },
          ]}
        />
      </header>
      <div className="scroll-page">{tab === "clawhub" ? <ClawHubTab /> : tab === "skillssh" ? <SkillsShTab /> : <ReposTab />}</div>
    </div>
  );
}
