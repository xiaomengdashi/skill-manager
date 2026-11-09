import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { call } from "../api";

/**
 * 技能正文来自外部来源，一律按受控 Markdown 渲染：不解析原始 HTML，不加载远程图片，
 * 只有 https 链接可以交给系统浏览器打开。
 */
export function Markdown({ source }: { source: string }) {
  return (
    <div className="prose">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ href, children }) => (
            <a
              href={href}
              onClick={(event) => {
                event.preventDefault();
                if (href && /^https:\/\//i.test(href)) void call("app.openExternal", { url: href }).catch(() => undefined);
              }}
            >
              {children}
            </a>
          ),
          img: ({ alt }) => <span className="prose-image">{alt || "image"}</span>,
        }}
      >
        {source}
      </ReactMarkdown>
    </div>
  );
}
