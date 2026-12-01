import type { PluginActionOutcome, PluginApp, PluginEntry, PluginMarketplace } from "../../shared/plugins";
import { syncMirrors } from "../sources/mirrors";
import * as agy from "./apps/agy";
import * as claude from "./apps/claude";
import * as codex from "./apps/codex";
import * as cursor from "./apps/cursor";
import * as grok from "./apps/grok";
import * as mcode from "./apps/mcode";
import * as openclaw from "./apps/openclaw";
import * as pi from "./apps/pi";
import * as qoder from "./apps/qoder";
import * as trae from "./apps/trae";
import * as zcode from "./apps/zcode";

function unsupported(app: PluginApp, op: string): never {
  throw new Error(`${app} does not support ${op}`);
}

const inflight = new Map<string, Promise<unknown>>();

function dedupe<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const existing = inflight.get(key) as Promise<T> | undefined;
  if (existing) return existing;
  const promise = fn().finally(() => {
    inflight.delete(key);
  });
  inflight.set(key, promise);
  return promise;
}

export function listInstalledPlugins(app: PluginApp): Promise<PluginEntry[]> {
  return dedupe(`installed:${app}`, () => {
    switch (app) {
      case "claude":
        return claude.listInstalled();
      case "codex":
        return codex.listInstalled();
      case "cursor":
        return cursor.listInstalled();
      case "grokbuild":
        return grok.listInstalled();
      case "mcode":
        return mcode.listInstalled();
      case "openclaw":
        return openclaw.listInstalled();
      case "pi":
        return pi.listInstalled();
      case "agy":
        return agy.listInstalled();
      case "zcode":
        return zcode.listInstalled();
      case "trae":
        return trae.listInstalled();
      case "qoder":
        return qoder.listInstalled();
    }
  });
}

export function listPluginCatalog(app: PluginApp): Promise<PluginEntry[]> {
  return dedupe(`catalog:${app}`, () => {
    switch (app) {
      case "claude":
        return claude.listCatalog();
      case "codex":
        return codex.listCatalog();
      case "cursor":
        return cursor.listCatalog();
      case "grokbuild":
        return grok.listCatalog();
      case "mcode":
        return mcode.listCatalog();
      case "openclaw":
        return openclaw.listCatalog();
      case "pi":
        return pi.listCatalog();
      case "agy":
        return agy.listCatalog();
      case "zcode":
        return zcode.listCatalog();
      case "trae":
        return Promise.resolve([]);
      case "qoder":
        return qoder.listCatalog();
    }
  });
}

export function listPluginMarketplaces(app: PluginApp): Promise<PluginMarketplace[]> {
  return dedupe(`market:${app}`, () => {
    switch (app) {
      case "claude":
        return claude.listMarketplaces();
      case "codex":
        return codex.listMarketplaces();
      case "cursor":
        return cursor.listMarketplaces();
      case "grokbuild":
        return grok.listMarketplaces();
      case "zcode":
        return zcode.listMarketplaces();
      case "qoder":
        return qoder.listMarketplaces();
      default:
        return Promise.resolve([]);
    }
  });
}

async function runAndSync<T extends PluginActionOutcome>(task: () => Promise<T>): Promise<T> {
  const result = await task();
  if (result.changed) await syncMirrors().catch(() => undefined);
  return result;
}

export async function installPlugin(app: PluginApp, id: string): Promise<PluginActionOutcome> {
  return runAndSync(() => {
    switch (app) {
      case "claude":
        return claude.install(id);
      case "codex":
        return codex.install(id);
      case "grokbuild":
        return grok.install(id);
      case "mcode":
        return mcode.install(id);
      case "openclaw":
        return openclaw.install(id);
      case "pi":
        return pi.install(id);
      case "agy":
        return agy.install(id);
      default:
        unsupported(app, "install");
    }
  });
}

export async function uninstallPlugin(app: PluginApp, id: string): Promise<PluginActionOutcome> {
  return runAndSync(() => {
    switch (app) {
      case "claude":
        return claude.uninstall(id);
      case "codex":
        return codex.uninstall(id);
      case "grokbuild":
        return grok.uninstall(id);
      case "mcode":
        return mcode.uninstall(id);
      case "openclaw":
        return openclaw.uninstall(id);
      case "pi":
        return pi.uninstall(id);
      case "agy":
        return agy.uninstall(id);
      default:
        unsupported(app, "uninstall");
    }
  });
}

export async function setPluginEnabled(app: PluginApp, id: string, enabled: boolean): Promise<PluginActionOutcome> {
  return runAndSync(() => {
    switch (app) {
      case "claude":
        return claude.setEnabled(id, enabled);
      case "codex":
        return codex.setEnabled(id, enabled);
      case "grokbuild":
        return grok.setEnabled(id, enabled);
      case "mcode":
        return mcode.setEnabled(id, enabled);
      case "openclaw":
        return openclaw.setEnabled(id, enabled);
      case "pi":
        return pi.setEnabled(id, enabled);
      case "agy":
        return agy.setEnabled(id, enabled);
      case "zcode":
        return zcode.setEnabled(id, enabled);
      case "trae":
        return trae.setEnabled(id, enabled);
      case "qoder":
        return qoder.setEnabled(id, enabled);
      default:
        unsupported(app, "setEnabled");
    }
  });
}

export async function updatePlugin(app: PluginApp, id: string): Promise<PluginActionOutcome> {
  return runAndSync(() => {
    switch (app) {
      case "claude":
        return claude.update(id);
      case "codex":
        return codex.update(id);
      case "grokbuild":
        return grok.update(id);
      case "openclaw":
        return openclaw.update(id);
      case "pi":
        return pi.update(id);
      case "agy":
        return agy.update(id);
      default:
        unsupported(app, "update");
    }
  });
}

export async function addPluginMarketplace(app: PluginApp, source: string): Promise<PluginActionOutcome> {
  switch (app) {
    case "claude":
      return claude.marketplaceAdd(source);
    case "codex":
      return codex.marketplaceAdd(source);
    case "grokbuild":
      return grok.marketplaceAdd(source);
    default:
      unsupported(app, "marketplaces");
  }
}

export async function removePluginMarketplace(app: PluginApp, name: string): Promise<PluginActionOutcome> {
  switch (app) {
    case "claude":
      return claude.marketplaceRemove(name);
    case "codex":
      return codex.marketplaceRemove(name);
    case "grokbuild":
      return grok.marketplaceRemove(name);
    default:
      unsupported(app, "marketplaces");
  }
}

export async function refreshPluginMarketplaces(app: PluginApp): Promise<PluginActionOutcome> {
  switch (app) {
    case "claude":
      return claude.marketplaceRefresh();
    case "codex":
      return codex.marketplaceRefresh();
    case "grokbuild":
      return grok.marketplaceRefresh();
    case "openclaw":
      return openclaw.marketplaceRefresh();
    case "agy":
      return agy.marketplaceRefresh();
    case "pi":
      return pi.marketplaceRefresh();
    default:
      unsupported(app, "refresh");
  }
}
