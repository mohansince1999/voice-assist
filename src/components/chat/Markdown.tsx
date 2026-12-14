import type { Element, ElementContent } from 'hast'
import { memo, type ReactNode } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import rehypeHighlight from 'rehype-highlight'
import remarkGfm from 'remark-gfm'
import { CopyButton } from './CopyButton'

function hastText(node: ElementContent | Element | undefined): string {
  if (!node) return ''
  if (node.type === 'text') return node.value
  if ('children' in node) return node.children.map((c) => hastText(c as ElementContent)).join('')
  return ''
}

function CodeBlock({ node, children }: { node?: Element; children?: ReactNode }) {
  const code = node?.children.find((c): c is Element => c.type === 'element' && c.tagName === 'code')
  const classes = (code?.properties?.className as string[] | undefined) ?? []
  const lang = classes.find((c) => c.startsWith('language-'))?.slice('language-'.length)
  const text = hastText(code).replace(/\n$/, '')
  return (
    <div className="not-prose my-4 overflow-hidden rounded-xl border border-border bg-[var(--code-bg)]">
      <div className="flex items-center justify-between border-b border-border bg-surface-2/60 px-3 py-1.5">
        <span className="font-mono text-[11px] text-muted lowercase">{lang ?? 'text'}</span>
        <CopyButton text={text} label="Copy code" showLabel className="px-1.5 py-0.5" />
      </div>
      <pre className="overflow-x-auto p-4 font-mono text-[13px] leading-6">{children}</pre>
    </div>
  )
}

const components: Components = {
  pre: ({ node, children }) => <CodeBlock node={node}>{children}</CodeBlock>,
  code: ({ className, children }) =>
    className?.includes('hljs') || className?.startsWith('language-') ? (
      <code className={className}>{children}</code>
    ) : (
      <code className="rounded-md bg-surface-2 px-1.5 py-0.5 font-mono text-[0.88em]">{children}</code>
    ),
  a: ({ href, children }) => (
    <a href={href} target="_blank" rel="noopener noreferrer" className="text-accent underline underline-offset-2">
      {children}
    </a>
  ),
  // Offline-first & private: never fetch remote images referenced by model output.
  img: ({ src, alt }) => (
    <span className="text-muted" title={typeof src === 'string' ? src : undefined}>
      [image: {alt || 'untitled'}]
    </span>
  ),
  table: ({ children }) => (
    <div className="my-4 overflow-x-auto rounded-xl border border-border">
      <table className="w-full border-collapse text-sm">{children}</table>
    </div>
  ),
  th: ({ children }) => <th className="border-b border-border bg-surface-2 px-3 py-2 text-left font-semibold">{children}</th>,
  td: ({ children }) => <td className="border-b border-border px-3 py-2 align-top">{children}</td>,
}

const remarkPlugins = [remarkGfm]
const rehypePlugins = [[rehypeHighlight, { detect: false }]] as const

export const Markdown = memo(function Markdown({ text }: { text: string }) {
  return (
    <div className="mla-prose">
      <ReactMarkdown remarkPlugins={remarkPlugins} rehypePlugins={rehypePlugins as never} components={components} skipHtml>
        {text}
      </ReactMarkdown>
    </div>
  )
})
