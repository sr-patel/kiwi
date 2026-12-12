import React, { useState, useRef, useEffect, useMemo } from 'react';
import { ChevronDown, Minus, Plus, X, Tag } from 'lucide-react';
import { useTags } from '@/hooks/useTags';
import { useTagCounts } from '@/hooks/useTagCounts';
import { getAccentHex } from '@/utils/accentColors';
import { useAppStore } from '@/store';
import { filterTags } from '@/utils/tagSearch';

interface TagSelectorProps {
  selectedTags: string[];
  excludedTags?: string[];
  onTagsChange: (tags: string[]) => void;
  onExcludedTagsChange?: (tags: string[]) => void;
  placeholder?: string;
  className?: string;
}

export const TagSelector: React.FC<TagSelectorProps> = ({
  selectedTags,
  excludedTags = [],
  onTagsChange,
  onExcludedTagsChange,
  placeholder = 'Include (+tag) or exclude (-tag)',
  className = '',
}) => {
  const { data: allTags = [], isLoading } = useTags();
  const { data: tagCounts } = useTagCounts();
  const accentColor = useAppStore((state) => state.accentColor);
  const [isOpen, setIsOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const normalizedTerm = searchTerm.trim().replace(/^[+-]/, '');
  const isTypingExclude = searchTerm.trim().startsWith('-');
  const alreadyUsed = useMemo(
    () => [...selectedTags, ...excludedTags],
    [selectedTags, excludedTags],
  );

  const filteredTags = useMemo(
    () => filterTags(allTags, normalizedTerm, { exclude: alreadyUsed }),
    [allTags, normalizedTerm, alreadyUsed],
  );

  const showResults = isOpen && normalizedTerm.length > 0;

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
        setSearchTerm('');
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleIncludeTag = (tag: string) => {
    if (!selectedTags.includes(tag)) {
      onTagsChange([...selectedTags, tag]);
    }
    if (excludedTags.includes(tag)) {
      onExcludedTagsChange?.(excludedTags.filter((t) => t !== tag));
    }
    setSearchTerm('');
    inputRef.current?.focus();
  };

  const handleExcludeTag = (tag: string) => {
    if (!onExcludedTagsChange) return;
    if (!excludedTags.includes(tag)) {
      onExcludedTagsChange([...excludedTags, tag]);
    }
    if (selectedTags.includes(tag)) {
      onTagsChange(selectedTags.filter((t) => t !== tag));
    }
    setSearchTerm('');
    inputRef.current?.focus();
  };

  const handleTagRemove = (tagToRemove: string) => {
    onTagsChange(selectedTags.filter((tag) => tag !== tagToRemove));
  };

  const handleExcludedTagRemove = (tagToRemove: string) => {
    onExcludedTagsChange?.(excludedTags.filter((tag) => tag !== tagToRemove));
  };

  const handleFlipToExclude = (tag: string) => {
    if (!onExcludedTagsChange) return;
    onTagsChange(selectedTags.filter((t) => t !== tag));
    if (!excludedTags.includes(tag)) {
      onExcludedTagsChange([...excludedTags, tag]);
    }
  };

  const handleFlipToInclude = (tag: string) => {
    onExcludedTagsChange?.(excludedTags.filter((t) => t !== tag));
    if (!selectedTags.includes(tag)) {
      onTagsChange([...selectedTags, tag]);
    }
  };

  const totalChipCount = selectedTags.length + excludedTags.length;

  return (
    <div className={`relative ${className}`} ref={containerRef}>
      <div
        className="flex min-h-[42px] w-full min-w-[200px] max-w-[460px] cursor-text items-center gap-2 rounded-lg border border-gray-300 bg-white px-3 py-2 dark:border-gray-700 dark:bg-gray-900"
        onClick={() => inputRef.current?.focus()}
      >
        <Tag className="h-4 w-4 shrink-0 text-gray-400" />

        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
          {selectedTags.map((tag) => (
            <span
              key={`inc-${tag}`}
              className="bg-primary-soft text-primary inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap"
            >
              {onExcludedTagsChange ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleFlipToExclude(tag);
                  }}
                  title={`Click to exclude "${tag}" instead`}
                  aria-label={`Switch ${tag} to exclude`}
                  className="cursor-pointer rounded hover:opacity-75"
                >
                  +
                </button>
              ) : (
                <span>+</span>
              )}
              <span>{tag}</span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleTagRemove(tag);
                }}
                className="cursor-pointer hover:opacity-80"
                aria-label={`Remove ${tag}`}
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}

          {excludedTags.map((tag) => (
            <span
              key={`exc-${tag}`}
              className="inline-flex shrink-0 items-center gap-1 rounded-md bg-rose-500/15 px-2 py-0.5 text-xs font-medium text-rose-600 dark:text-rose-400 whitespace-nowrap"
            >
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleFlipToInclude(tag);
                }}
                title={`Click to include "${tag}" instead`}
                aria-label={`Switch ${tag} to include`}
                className="cursor-pointer rounded hover:opacity-75"
              >
                −
              </button>
              <span className="line-through decoration-rose-500/60">{tag}</span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleExcludedTagRemove(tag);
                }}
                className="cursor-pointer hover:opacity-80"
                aria-label={`Remove excluded ${tag}`}
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}

          <input
            ref={inputRef}
            type="text"
            value={searchTerm}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              setIsOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && normalizedTerm) {
                e.preventDefault();
                const targetTag = filteredTags[0] ?? normalizedTerm;
                if (isTypingExclude && onExcludedTagsChange) {
                  handleExcludeTag(targetTag);
                } else {
                  handleIncludeTag(targetTag);
                }
              } else if (e.key === 'Escape') {
                setIsOpen(false);
                setSearchTerm('');
              }
            }}
            onFocus={() => setIsOpen(true)}
            placeholder={totalChipCount === 0 ? placeholder : '+tag or -tag…'}
            aria-label="Filter by tags"
            className="min-w-[90px] flex-1 border-0 bg-transparent py-0.5 text-sm text-gray-900 placeholder:text-gray-500 focus:outline-none focus:ring-0 dark:text-gray-100 dark:placeholder:text-gray-400"
          />
        </div>

        <ChevronDown
          className={`h-4 w-4 shrink-0 text-gray-400 transition-transform ${isOpen ? 'rotate-180' : ''}`}
        />
      </div>

      {showResults && (
        <div className="absolute top-full left-0 z-20 mt-1 max-h-64 w-full min-w-[240px] max-w-[460px] overflow-y-auto rounded-lg border border-gray-300 bg-white text-gray-900 shadow-lg dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100">
          <div className="flex items-center justify-between border-b border-gray-200 px-3 py-2 dark:border-gray-700">
            <span className="text-xs text-gray-500 dark:text-gray-400">
              {totalChipCount > 0
                ? `${selectedTags.length} included${excludedTags.length > 0 ? `, ${excludedTags.length} excluded` : ''}`
                : 'Click to include (+), or − to exclude'}
            </span>
            <button
              type="button"
              onClick={() => {
                setIsOpen(false);
                setSearchTerm('');
              }}
              className="cursor-pointer text-xs"
              style={{ color: getAccentHex(accentColor) }}
            >
              Done
            </button>
          </div>

          {isLoading ? (
            <div className="p-3 text-sm text-gray-500 dark:text-gray-400">Loading tags…</div>
          ) : filteredTags.length === 0 ? (
            <div className="p-3 text-sm text-gray-500 dark:text-gray-400">No tags found</div>
          ) : (
            <div className="py-1">
              {filteredTags.map((tag) => (
                <div
                  key={tag}
                  className="flex items-center justify-between gap-2 px-2 py-1 hover:bg-gray-100 dark:hover:bg-gray-800"
                >
                  <button
                    type="button"
                    onClick={() =>
                      isTypingExclude && onExcludedTagsChange
                        ? handleExcludeTag(tag)
                        : handleIncludeTag(tag)
                    }
                    className="flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 px-1 py-1 text-left text-sm text-gray-900 dark:text-gray-100"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      {isTypingExclude ? (
                        <Minus className="h-3.5 w-3.5 shrink-0 text-rose-500" />
                      ) : (
                        <Plus className="h-3.5 w-3.5 shrink-0 text-gray-500 dark:text-gray-400" />
                      )}
                      <span className="truncate">{tag}</span>
                    </span>
                    {tagCounts?.[tag] != null && (
                      <span className="shrink-0 text-xs text-gray-500 dark:text-gray-400">
                        {tagCounts[tag]}
                      </span>
                    )}
                  </button>
                  {onExcludedTagsChange && !isTypingExclude && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleExcludeTag(tag);
                      }}
                      title={`Exclude "${tag}"`}
                      aria-label={`Exclude ${tag}`}
                      className="shrink-0 cursor-pointer rounded-md p-1 text-rose-500 transition-colors hover:bg-rose-500/15"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          {normalizedTerm && !allTags.includes(normalizedTerm) && (
            <div className="flex items-center gap-1 border-t border-gray-200 p-1.5 dark:border-gray-700">
              <button
                type="button"
                onClick={() => handleIncludeTag(normalizedTerm)}
                className="flex flex-1 cursor-pointer items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-xs font-medium hover:bg-gray-100 dark:hover:bg-gray-800"
                style={{ color: getAccentHex(accentColor) }}
              >
                <Plus className="h-3.5 w-3.5" />
                Include &quot;{normalizedTerm}&quot;
              </button>
              {onExcludedTagsChange && (
                <button
                  type="button"
                  onClick={() => handleExcludeTag(normalizedTerm)}
                  className="flex cursor-pointer items-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-500/10 dark:text-rose-400"
                >
                  <Minus className="h-3.5 w-3.5" />
                  Exclude
                </button>
              )}
            </div>
          )}

          {totalChipCount > 0 && (
            <div className="border-t border-gray-200 px-3 py-2 dark:border-gray-700">
              <p className="text-xs text-gray-500 dark:text-gray-400">
                Matches ALL included (+) tags and NONE of the excluded (−) tags
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
