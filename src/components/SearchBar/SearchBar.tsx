import React, { useState, useEffect, useRef } from 'react';
import { Search, X } from 'lucide-react';
import { useAppStore } from '@/store';
import { getAccentRing } from '@/utils/accentColors';
import { TagSelector } from '@/components/TagSelector/TagSelector';
import { ColorPaletteFilter } from './ColorPaletteFilter';

interface SearchBarProps {
  className?: string;
}

export const SearchBar: React.FC<SearchBarProps> = ({ className = '' }) => {
  const { searchQuery, setSearchQuery, filters, setFilters, accentColor } = useAppStore();
  const [inputValue, setInputValue] = useState('');
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [excludedTags, setExcludedTags] = useState<string[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const debounceRef = useRef<number | null>(null);
  const pendingQueryRef = useRef<string | null>(null);

  // Flush (don't discard) a pending debounced query on unmount: navigating
  // between routes unmounts this bar, and dropping the update would resurrect
  // the previous search text in the newly mounted bar.
  useEffect(
    () => () => {
      if (debounceRef.current) {
        window.clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
      if (pendingQueryRef.current !== null) {
        setSearchQuery(pendingQueryRef.current);
        pendingQueryRef.current = null;
      }
    },
    [setSearchQuery],
  );

  // Parse search query to separate content, included tags (tag: / #), and excluded tags (-tag:)
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setInputValue('');
      setSelectedTags([]);
      setExcludedTags([]);
      return;
    }

    const parts = trimmed.split(/\s+/);
    const tagParts: string[] = [];
    const excludeParts: string[] = [];
    const contentParts: string[] = [];

    const isDirective = (token: string) =>
      token.startsWith('tag:') || token.startsWith('-tag:') || token.startsWith('#');

    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      if (isDirective(part)) {
        const isExclude = part.startsWith('-tag:');
        const tagContent: string[] = [];

        i++;
        while (i < parts.length && !isDirective(parts[i])) {
          tagContent.push(parts[i]);
          i++;
        }
        i--;

        const fullTag = part + (tagContent.length > 0 ? ' ' + tagContent.join(' ') : '');
        const tag = fullTag.replace(/^(-tag:|tag:|#)/, '').trim();
        if (tag) {
          if (isExclude) excludeParts.push(tag);
          else tagParts.push(tag);
        }
      } else {
        contentParts.push(part);
      }
    }

    setInputValue(contentParts.join(' '));
    setSelectedTags(tagParts);
    setExcludedTags(excludeParts);
  }, [searchQuery]);

  // Update search query when inputs change (debounced)
  const updateSearchQuery = (content: string, includeTags: string[], excludeTags: string[]) => {
    const contentParts = content.trim().split(' ').filter(Boolean);
    const includeParts = includeTags.map((tag) => `tag:${tag}`);
    const excludeParts = excludeTags.map((tag) => `-tag:${tag}`);

    const searchParts = [...contentParts, ...includeParts, ...excludeParts];
    const newQuery = searchParts.join(' ');
    if (debounceRef.current) {
      window.clearTimeout(debounceRef.current);
    }
    pendingQueryRef.current = newQuery;
    debounceRef.current = window.setTimeout(() => {
      pendingQueryRef.current = null;
      debounceRef.current = null;
      setSearchQuery(newQuery);
    }, 300);
  };

  const handleContentChange = (value: string) => {
    setInputValue(value);
    updateSearchQuery(value, selectedTags, excludedTags);
  };

  const handleTagsChange = (tags: string[]) => {
    setSelectedTags(tags);
    updateSearchQuery(inputValue, tags, excludedTags);
  };

  const handleExcludedTagsChange = (tags: string[]) => {
    setExcludedTags(tags);
    updateSearchQuery(inputValue, selectedTags, tags);
  };

  const handleClearSearch = () => {
    setInputValue('');
    setSelectedTags([]);
    setExcludedTags([]);
    if (debounceRef.current) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    pendingQueryRef.current = null;
    setSearchQuery('');
    setFilters({ ...filters, tags: [], excludeTags: [], color: null });
  };

  const hasSearchContent =
    Boolean(inputValue.trim()) ||
    selectedTags.length > 0 ||
    excludedTags.length > 0 ||
    Boolean(filters.color);

  return (
    <div className={`flex flex-wrap items-center gap-2 ${className}`}>
      {/* Main file/content search input */}
      <div
        className="relative flex-shrink-0"
        style={{
          minWidth: '180px',
          maxWidth: inputValue.trim() ? 'none' : '210px',
          width: inputValue.trim() ? 'auto' : '210px',
        }}
      >
        <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-4 h-4" />
        <input
          ref={inputRef}
          type="text"
          aria-label="Search"
          placeholder="Search files…"
          value={inputValue}
          onChange={(e) => handleContentChange(e.target.value)}
          className={`w-full pl-10 pr-8 py-2 border border-gray-300 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100 focus:ring-2 ${getAccentRing(accentColor)} focus:border-transparent`}
        />
        {hasSearchContent && (
          <button
            type="button"
            onClick={handleClearSearch}
            aria-label="Clear search"
            className="absolute right-3 top-1/2 transform -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Multi-tag include/exclude selector */}
      <div className="flex-1 min-w-[200px]" data-tag-selector>
        <TagSelector
          selectedTags={selectedTags}
          excludedTags={excludedTags}
          onTagsChange={handleTagsChange}
          onExcludedTagsChange={handleExcludedTagsChange}
          placeholder="Include (+tag) or exclude (-tag)"
        />
      </div>

      {/* Visual Color Palette Filter */}
      <ColorPaletteFilter />
    </div>
  );
};
