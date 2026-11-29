import Placeholder from '@tiptap/extension-placeholder';
import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { Bold, Italic, Redo2, Undo2 } from 'lucide-react';
import { cn } from '@/lib/cn';
import { estimateLines } from '@/lib/oab';

interface Props {
  /** HTML inicial (a resposta salva) */
  initialHtml: string;
  onChange: (html: string, text: string) => void;
  placeholder?: string;
  /** limite de linhas da FGV (150 na peça, 30 por questão) */
  lineLimit: number;
  ariaLabel: string;
  minHeight?: string;
  disabled?: boolean;
}

/** Editor da resposta: negrito, itálico, desfazer/refazer e contadores (caracteres, palavras, linhas). */
export function AnswerEditor({ initialHtml, onChange, placeholder, lineLimit, ariaLabel, minHeight = '40vh', disabled }: Props) {
  const editor = useEditor({
    extensions: [StarterKit.configure({ heading: false, codeBlock: false, blockquote: false, horizontalRule: false }), Placeholder.configure({ placeholder: placeholder ?? 'Escreva aqui…' })],
    content: initialHtml,
    editable: !disabled,
    immediatelyRender: false,
    editorProps: { attributes: { class: 'tiptap px-4 py-3 font-serif text-[15px] leading-relaxed outline-none', style: `min-height:${minHeight}`, 'aria-label': ariaLabel } },
    onUpdate: ({ editor: e }) => onChange(e.getHTML(), e.getText({ blockSeparator: '\n' })),
  });
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const text = e?.getText({ blockSeparator: '\n' }) ?? '';
      return {
        bold: e?.isActive('bold') ?? false,
        italic: e?.isActive('italic') ?? false,
        chars: text.replace(/\n/g, '').length,
        words: text.trim() ? text.trim().split(/\s+/).length : 0,
        lines: estimateLines(text),
        canUndo: e?.can().undo() ?? false,
        canRedo: e?.can().redo() ?? false,
      };
    },
  });

  const btn = (active: boolean) => cn('grid size-8 place-items-center rounded-md transition-colors disabled:opacity-40', active ? 'bg-primary-soft text-primary-text' : 'text-text-muted hover:bg-primary-soft hover:text-text');
  const over = (state?.lines ?? 0) > lineLimit;

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-surface">
      {!disabled && (
        <div className="flex items-center gap-1 border-b border-border px-2 py-1" role="toolbar" aria-label="Formatação">
          <button type="button" className={btn(!!state?.bold)} onClick={() => editor?.chain().focus().toggleBold().run()} aria-label="Negrito" aria-pressed={!!state?.bold}>
            <Bold className="size-4" />
          </button>
          <button type="button" className={btn(!!state?.italic)} onClick={() => editor?.chain().focus().toggleItalic().run()} aria-label="Itálico" aria-pressed={!!state?.italic}>
            <Italic className="size-4" />
          </button>
          <span className="mx-1 h-5 w-px bg-border" aria-hidden />
          <button type="button" className={btn(false)} disabled={!state?.canUndo} onClick={() => editor?.chain().focus().undo().run()} aria-label="Desfazer">
            <Undo2 className="size-4" />
          </button>
          <button type="button" className={btn(false)} disabled={!state?.canRedo} onClick={() => editor?.chain().focus().redo().run()} aria-label="Refazer">
            <Redo2 className="size-4" />
          </button>
        </div>
      )}
      <EditorContent editor={editor} className="bg-bg" />
      <div className="flex flex-wrap justify-end gap-x-3 border-t border-border px-3 py-1.5 text-xs text-text-muted tabular-nums">
        <span>{state?.chars ?? 0} caracteres</span>
        <span>{state?.words ?? 0} palavras</span>
        <span className={cn(over && 'font-semibold text-error')}>
          ≈ {state?.lines ?? 0}/{lineLimit} linhas{over ? ' (passou do limite da folha)' : ''}
        </span>
      </div>
    </div>
  );
}
