import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
} from 'react';
import { BEJIE_MAP, BejieItem, parseCommentWithBejies } from '../lib/bejies';

export interface BejieComposerHandle {
  insertBejie: (bejie: BejieItem) => void;
  focus: () => void;
  clear: () => void;
}

interface BejieComposerProps {
  value: string;
  onChange: (nextValue: string) => void;
  onSubmit: () => void;
  placeholder?: string;
  disabled?: boolean;
  maxLength?: number;
}

function createBejieImg(bejie: BejieItem): HTMLImageElement {
  const img = document.createElement('img');
  img.src = bejie.src;
  img.alt = bejie.label;
  img.dataset.bejie = bejie.id;
  img.contentEditable = 'false';
  img.draggable = false;
  img.className =
    'inline-block w-6 h-6 object-contain align-middle -translate-y-[2px] mx-0.5 -my-0.5 select-none pointer-events-auto';
  return img;
}

function serializeNode(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return (node.nodeValue || '').replace(/\u00A0/g, ' ');
  }
  if (node.nodeType === Node.ELEMENT_NODE) {
    const el = node as HTMLElement;
    const bejieId = el.dataset?.bejie;
    if (bejieId && BEJIE_MAP[bejieId]) {
      return BEJIE_MAP[bejieId].shortcode;
    }
    if (el.tagName === 'BR') return '';
    let out = '';
    el.childNodes.forEach((child) => {
      out += serializeNode(child);
    });
    return out;
  }
  return '';
}

function serializeEditor(root: HTMLElement): string {
  let out = '';
  root.childNodes.forEach((child) => {
    out += serializeNode(child);
  });
  return out;
}

function renderValueIntoEditor(root: HTMLElement, text: string): void {
  root.replaceChildren();
  if (!text) return;
  const segments = parseCommentWithBejies(text);
  for (const seg of segments) {
    if (seg.type === 'text') {
      root.appendChild(document.createTextNode(seg.value));
    } else {
      root.appendChild(createBejieImg(seg.bejie));
    }
  }
}

export const BejieComposer = forwardRef<BejieComposerHandle, BejieComposerProps>(
  (
    {
      value,
      onChange,
      onSubmit,
      placeholder = 'Add a comment...',
      disabled = false,
      maxLength = 2000,
    },
    ref
  ) => {
    const editorRef = useRef<HTMLDivElement>(null);
    const savedRangeRef = useRef<Range | null>(null);
    const lastEmittedRef = useRef<string>(value);

    const saveSelection = useCallback(() => {
      const root = editorRef.current;
      const sel = window.getSelection();
      if (!root || !sel || sel.rangeCount === 0) return;
      const range = sel.getRangeAt(0);
      if (root.contains(range.commonAncestorContainer)) {
        savedRangeRef.current = range.cloneRange();
      }
    }, []);

    const placeCaretAfter = useCallback((node: Node) => {
      const root = editorRef.current;
      if (!root) return;
      const range = document.createRange();
      range.setStartAfter(node);
      range.collapse(true);
      const sel = window.getSelection();
      if (sel) {
        sel.removeAllRanges();
        sel.addRange(range);
      }
      savedRangeRef.current = range.cloneRange();
    }, []);

    const emitCurrentValue = useCallback(() => {
      const root = editorRef.current;
      if (!root) return;
      const raw = serializeEditor(root);
      if (!raw) {
        // Strip stray <br> left behind by browsers when emptied
        if (root.childNodes.length > 0) {
          root.replaceChildren();
        }
      }
      const next = raw.length > maxLength ? raw.slice(0, maxLength) : raw;
      lastEmittedRef.current = next;
      onChange(next);
    }, [maxLength, onChange]);

    // Convert typed ":bejie_xxx:" inside active text node directly into an inline sticker
    const upgradeTypedShortcodeAtCaret = useCallback(() => {
      const root = editorRef.current;
      const sel = window.getSelection();
      if (!root || !sel || sel.rangeCount === 0 || !sel.isCollapsed) return false;
      const range = sel.getRangeAt(0);
      if (!root.contains(range.startContainer)) return false;
      if (range.startContainer.nodeType !== Node.TEXT_NODE) return false;

      const textNode = range.startContainer as Text;
      const text = textNode.nodeValue || '';
      const caret = range.startOffset;
      const before = text.slice(0, caret);
      const match = before.match(/:(bejie_[a-z_]+):$/);
      if (!match) return false;

      const bejie = BEJIE_MAP[match[1]];
      if (!bejie) return false;

      const matchStart = caret - match[0].length;
      const head = text.slice(0, matchStart);
      const tail = text.slice(caret);
      const parent = textNode.parentNode;
      if (!parent) return false;

      const img = createBejieImg(bejie);
      const tailNode = document.createTextNode(tail);

      if (head) {
        textNode.nodeValue = head;
        parent.insertBefore(img, textNode.nextSibling);
      } else {
        parent.insertBefore(img, textNode);
        parent.removeChild(textNode);
      }

      if (tail) {
        parent.insertBefore(tailNode, img.nextSibling);
      }

      placeCaretAfter(img);
      return true;
    }, [placeCaretAfter]);

    // Sync external resets/changes (e.g. clearing after comment submit)
    useEffect(() => {
      const root = editorRef.current;
      if (!root) return;
      if (value === lastEmittedRef.current) return;
      lastEmittedRef.current = value;
      renderValueIntoEditor(root, value);
      if (!value) {
        savedRangeRef.current = null;
      }
    }, [value]);

    // Track cursor whenever selection moves inside editor
    useEffect(() => {
      const onSelChange = () => saveSelection();
      document.addEventListener('selectionchange', onSelChange);
      return () => document.removeEventListener('selectionchange', onSelChange);
    }, [saveSelection]);

    const insertBejie = useCallback(
      (bejie: BejieItem) => {
        const root = editorRef.current;
        if (!root || disabled) return;

        const current = serializeEditor(root);
        if (current.length + bejie.shortcode.length + 1 > maxLength) return;

        root.focus();

        let range: Range;
        if (
          savedRangeRef.current &&
          root.contains(savedRangeRef.current.commonAncestorContainer)
        ) {
          range = savedRangeRef.current.cloneRange();
        } else {
          range = document.createRange();
          range.selectNodeContents(root);
          range.collapse(false);
        }

        range.deleteContents();

        const img = createBejieImg(bejie);
        range.insertNode(img);
        placeCaretAfter(img);
        emitCurrentValue();
      },
      [disabled, maxLength, placeCaretAfter, emitCurrentValue]
    );

    useImperativeHandle(
      ref,
      () => ({
        insertBejie,
        focus: () => editorRef.current?.focus(),
        clear: () => {
          const root = editorRef.current;
          if (root) root.replaceChildren();
          savedRangeRef.current = null;
          lastEmittedRef.current = '';
        },
      }),
      [insertBejie]
    );

    const handleInput = () => {
      upgradeTypedShortcodeAtCaret();
      emitCurrentValue();
      saveSelection();
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        if (!disabled && value.trim()) {
          onSubmit();
        }
      }
    };

    const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
      e.preventDefault();
      const root = editorRef.current;
      if (!root || disabled) return;

      const rawText = e.clipboardData
        .getData('text/plain')
        .replace(/\r?\n/g, ' ');
      if (!rawText) return;

      const currentLen = serializeEditor(root).length;
      const remaining = maxLength - currentLen;
      if (remaining <= 0) return;

      const clipped = rawText.slice(0, remaining);
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0) return;
      const range = sel.getRangeAt(0);
      if (!root.contains(range.commonAncestorContainer)) return;

      range.deleteContents();
      const segments = parseCommentWithBejies(clipped);
      let lastNode: Node | null = null;
      const frag = document.createDocumentFragment();
      for (const seg of segments) {
        const node =
          seg.type === 'text'
            ? document.createTextNode(seg.value)
            : createBejieImg(seg.bejie);
        frag.appendChild(node);
        lastNode = node;
      }
      range.insertNode(frag);
      if (lastNode) placeCaretAfter(lastNode);
      emitCurrentValue();
    };

    const isEmpty = value.length === 0;

    return (
      <div className="relative flex-1 min-w-0">
        {isEmpty && (
          <span
            aria-hidden="true"
            className="pointer-events-none select-none absolute inset-y-0 left-0 flex items-center text-[14px] text-[#737373] truncate"
          >
            {placeholder}
          </span>
        )}
        <div
          ref={editorRef}
          role="textbox"
          aria-label={placeholder}
          aria-multiline="true"
          contentEditable={!disabled}
          suppressContentEditableWarning
          onInput={handleInput}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
          onKeyUp={saveSelection}
          onMouseUp={saveSelection}
          onBlur={saveSelection}
          className={`w-full min-h-[28px] max-h-32 overflow-y-auto py-1 bg-transparent text-[14px] leading-[1.55] text-[#0f0f0f] focus:outline-none whitespace-pre-wrap break-words ${
            disabled ? 'opacity-60 pointer-events-none' : ''
          }`}
        />
      </div>
    );
  }
);

BejieComposer.displayName = 'BejieComposer';
