import { useEffect, useMemo, useRef, useState } from 'react';
import { Building2, Check, ChevronDown, Search, X } from 'lucide-react';
import { useIndustries } from '../hooks/useIndustries';

interface IndustrySelectProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
}

/**
 * Professional searchable industry dropdown.
 * Fetches all industries in real-time from the `industries` table and lets the
 * user type to filter. Falls back gracefully while loading or on error.
 */
export function IndustrySelect({
  value,
  onChange,
  placeholder = 'Select industry...',
  className = '',
}: IndustrySelectProps) {
  const { industries, loading } = useIndustries();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  // Close on outside click / Escape
  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleClick);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClick);
      document.removeEventListener('keydown', handleKey);
    };
  }, []);

  // Focus search when the panel opens
  useEffect(() => {
    if (open) {
      setQuery('');
      setTimeout(() => searchRef.current?.focus(), 50);
    }
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return industries;
    return industries.filter((i) => i.name.toLowerCase().includes(q));
  }, [industries, query]);

  const handleSelect = (name: string) => {
    onChange(name);
    setOpen(false);
  };

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      {/* Trigger (div[role=button] so the inner clear button stays valid HTML) */}
      <div
        role="button"
        tabIndex={0}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setOpen((o) => !o);
          }
        }}
        className="w-full flex items-center justify-between gap-3 px-4 py-3 rounded-xl border border-[#E6E3DB] bg-white text-left cursor-pointer focus:border-[#24BA35] focus:ring-2 focus:ring-[#E6E3DB] outline-none transition-all hover:border-[#E6E3DB]"
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span className="flex items-center gap-3.5 min-w-0">
          <Building2 className="w-4 h-4 text-[#6A716B] shrink-0" />
          <span className={`truncate text-sm ${value ? 'text-[#0B0F0C] font-medium' : 'text-[#6A716B]'}`}>
            {value || (loading ? 'Loading industries...' : placeholder)}
          </span>
        </span>
        {value ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onChange('');
              setOpen(false);
            }}
            className="-my-2 -mr-1.5 shrink-0 inline-flex h-9 w-9 items-center justify-center rounded-full hover:bg-[#F7F6F2] text-[#6A716B] hover:text-[#6A716B] transition-colors"
            aria-label="Clear industry"
          >
            <X className="w-4 h-4" />
          </button>
        ) : (
          <ChevronDown
            className={`w-4 h-4 text-[#6A716B] shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
          />
        )}
      </div>

      {/* Panel */}
      {open && (
        <div className="menu-surface absolute z-50 mt-2 w-full bg-white rounded-xl border border-[#E6E3DB]   overflow-hidden animate-in fade-in zoom-in-95 duration-150">
          {/* Search */}
          <div className="p-3 border-b border-[#F7F6F2]">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#6A716B]" />
              <input
                ref={searchRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search industries..."
                className="w-full pl-9 pr-3 py-2 rounded-lg bg-[#F7F6F2] border border-[#E6E3DB] text-sm focus:border-[#24BA35] focus:ring-2 focus:ring-[#E6E3DB] outline-none transition-all" aria-label="Search industries..." />
            </div>
          </div>

          {/* List */}
          <div role="listbox" className="max-h-60 overflow-y-auto py-1.5">
            {filtered.length === 0 ? (
              <p className="px-4 py-6 text-center text-sm text-[#6A716B]">No industries found</p>
            ) : (
              filtered.map((industry) => {
                const isSelected = industry.name === value;
                return (
                  <button
                    key={industry.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => handleSelect(industry.name)}
                    className={`w-full flex items-center justify-between gap-3 px-4 py-2.5 text-sm transition-colors ${
                      isSelected
                        ? 'bg-[#EAF5EA] text-[#14861F] font-medium'
                        : 'text-[#0B0F0C] hover:bg-[#F7F6F2]'
                    }`}
                  >
                    <span className="flex items-center gap-3.5 min-w-0">
                      <Building2 className={`w-4 h-4 shrink-0 ${isSelected ? 'text-[#24BA35]' : 'text-[#E6E3DB]'}`} />
                      <span className="truncate">{industry.name}</span>
                    </span>
                    {isSelected && <Check className="w-4 h-4 text-[#14861F] shrink-0" />}
                  </button>
                );
              })
            )}
          </div>

          {/* Footer count */}
          <div className="px-4 py-2 bg-[#F7F6F2] border-t border-[#F7F6F2] flex items-center justify-between">
            <span className="text-xs font-bold text-[#6A716B] uppercase tracking-wider">
              {industries.length} industries
            </span>
            <span className="text-xs text-[#6A716B]">Real-time · All sectors</span>
          </div>
        </div>
      )}
    </div>
  );
}
