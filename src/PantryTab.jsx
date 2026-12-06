import { useState, useMemo } from 'react';
import { pb } from './pocketbaseClient';
import {
  Package, Plus, Search, Trash2, X, Check, AlertTriangle,
  Sparkles, FolderPlus, Loader2
} from 'lucide-react';

export const DEFAULT_PANTRY_GROUPS = [
  'Kruiden & Specerijen',
  'Olie, Azijn & Sauzen',
  'Granen, Pasta & Rijst',
  'Conserven & Potten',
  'Bakbenodigdheden',
  'Noten, Zaden & Gedroogd',
  'Overig'
];

const STATUS_META = {
  in_stock: {
    label: 'Op voorraad',
    badge: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300',
    dot: 'bg-emerald-500'
  },
  low: {
    label: 'Bijna op',
    badge: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300',
    dot: 'bg-amber-500'
  },
  out: {
    label: 'Op / Bijkopen',
    badge: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300',
    dot: 'bg-red-500'
  }
};

export default function PantryTab({ pantryItems, setPantryItems }) {
  const [selectedGroup, setSelectedGroup] = useState('All');
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'in_stock' | 'low' | 'out'
  const [searchQuery, setSearchQuery] = useState('');

  // Quick Add states
  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState('Kruiden & Specerijen');
  const [newNote, setNewNote] = useState('');
  const [isBulkMode, setIsBulkMode] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const availableGroups = useMemo(() => {
    const map = new Map();
    DEFAULT_PANTRY_GROUPS.forEach((g) => map.set(g.toLowerCase(), g));
    pantryItems.forEach((item) => {
      if (item.category && item.category.trim()) {
        const key = item.category.trim().toLowerCase();
        if (!map.has(key)) map.set(key, item.category.trim());
      }
    });
    return Array.from(map.values());
  }, [pantryItems]);

  async function handleAddItems(e) {
    e.preventDefault();
    if (!newName.trim()) return;

    const categoryToUse = newCategory.trim() || 'Kruiden & Specerijen';
    const names = isBulkMode
      ? newName
          .split(',')
          .map((n) => n.trim())
          .filter(Boolean)
      : [newName.trim()];

    if (names.length === 0) return;

    setIsSaving(true);
    try {
      const createdRecords = [];
      for (const itemName of names) {
        const rec = await pb.collection('pantry_items').create(
          {
            name: itemName,
            category: categoryToUse,
            status: 'in_stock',
            quantity_note: isBulkMode ? '' : newNote.trim()
          },
          { requestKey: null }
        );
        createdRecords.push(rec);
      }
      setPantryItems((prev) => [...createdRecords, ...prev]);
      setNewName('');
      setNewNote('');
    } catch (err) {
      console.error('Keukenkast item toevoegen mislukt:', err);
      alert('Kon item(s) niet toevoegen: ' + err.message);
    } finally {
      setIsSaving(false);
    }
  }

  async function handleCycleStatus(item) {
    const order = ['in_stock', 'low', 'out'];
    const currentIdx = order.indexOf(item.status || 'in_stock');
    const nextStatus = order[(currentIdx + 1) % order.length];
    try {
      const updated = await pb.collection('pantry_items').update(item.id, {
        status: nextStatus
      });
      setPantryItems((prev) => prev.map((it) => (it.id === item.id ? updated : it)));
    } catch (err) {
      console.error('Status bijwerken mislukt:', err);
    }
  }

  async function handleDeleteItem(id) {
    try {
      await pb.collection('pantry_items').delete(id);
      setPantryItems((prev) => prev.filter((it) => it.id !== id));
    } catch (err) {
      console.error('Verwijderen mislukt:', err);
    }
  }

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return pantryItems.filter((item) => {
      if (selectedGroup !== 'All') {
        if ((item.category || 'Overig').toLowerCase() !== selectedGroup.toLowerCase()) {
          return false;
        }
      }
      if (statusFilter !== 'all' && (item.status || 'in_stock') !== statusFilter) {
        return false;
      }
      if (q) {
        return (
          (item.name || '').toLowerCase().includes(q) ||
          (item.category || '').toLowerCase().includes(q) ||
          (item.quantity_note || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [pantryItems, selectedGroup, statusFilter, searchQuery]);

  // Group items by subgroup for clear visual layout
  const groupedSections = useMemo(() => {
    const groups = new Map();
    availableGroups.forEach((g) => groups.set(g, []));

    filteredItems.forEach((item) => {
      const cat = item.category?.trim() || 'Overig';
      if (!groups.has(cat)) groups.set(cat, []);
      groups.get(cat).push(item);
    });

    return Array.from(groups.entries())
      .filter(([, items]) => items.length > 0)
      .map(([groupName, items]) => ({
        groupName,
        items: [...items].sort((a, b) => (a.name || '').localeCompare(b.name || '', 'nl'))
      }));
  }, [filteredItems, availableGroups]);

  const spicesCount = useMemo(
    () =>
      pantryItems.filter(
        (i) =>
          (i.category || '').toLowerCase() === 'kruiden & specerijen' &&
          (i.status || 'in_stock') !== 'out'
      ).length,
    [pantryItems]
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white dark:bg-gray-800 rounded-2xl p-5 border dark:border-gray-700 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-3 rounded-xl bg-amber-100 dark:bg-amber-900/40 text-amber-600 dark:text-amber-400">
            <Package size={28} />
          </div>
          <div>
            <h2 className="text-2xl font-bold dark:text-white">Keukenkast</h2>
            <p className="text-sm text-gray-500 dark:text-gray-400">
              <strong>{pantryItems.length}</strong> producten totaal •{' '}
              <span className="text-amber-600 dark:text-amber-400 font-semibold">
                {spicesCount} kruiden & specerijen
              </span>{' '}
              op voorraad
            </p>
          </div>
        </div>

        {/* Search Input */}
        <div className="relative w-full md:w-80">
          <Search className="absolute left-3 top-2.5 text-gray-400" size={18} />
          <input
            type="text"
            placeholder="Zoek kruid of voorraaditem..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-8 py-2 border dark:border-gray-700 rounded-xl bg-gray-50 dark:bg-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-amber-500 text-sm"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-2.5 text-gray-400 hover:text-gray-600"
            >
              <X size={16} />
            </button>
          )}
        </div>
      </div>

      {/* Quick Add Card */}
      <form
        onSubmit={handleAddItems}
        className="bg-white dark:bg-gray-800 rounded-2xl p-4 border dark:border-gray-700 shadow-sm space-y-3"
      >
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400 flex items-center gap-1.5">
            <Sparkles size={14} className="text-amber-500" /> Snel toevoegen aan keukenkast
          </span>
          <label className="flex items-center gap-1.5 text-xs font-semibold text-amber-600 dark:text-amber-400 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={isBulkMode}
              onChange={(e) => setIsBulkMode(e.target.checked)}
              className="rounded text-amber-600"
            />
            Meerdere tegelijk (komma-gescheiden)
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
          <div className="md:col-span-5">
            <input
              type="text"
              placeholder={
                isBulkMode
                  ? 'bv. Komijn, Kurkuma, Gerookt paprikapoeder, Oregano...'
                  : 'Naam (bv. Komijnpoeder, Olijfolie...)'
              }
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className="w-full p-2.5 border dark:border-gray-700 rounded-xl dark:bg-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-amber-500 text-sm"
            />
          </div>

          <div className="md:col-span-4">
            <input
              type="text"
              list="pantry-subgroups"
              placeholder="Subgroep (bv. Kruiden & Specerijen)"
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value)}
              className="w-full p-2.5 border dark:border-gray-700 rounded-xl dark:bg-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-amber-500 text-sm"
            />
            <datalist id="pantry-subgroups">
              {availableGroups.map((grp) => (
                <option key={grp} value={grp} />
              ))}
            </datalist>
          </div>

          {!isBulkMode && (
            <div className="md:col-span-2">
              <input
                type="text"
                placeholder="Notitie (opt.)"
                value={newNote}
                onChange={(e) => setNewNote(e.target.value)}
                className="w-full p-2.5 border dark:border-gray-700 rounded-xl dark:bg-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-amber-500 text-sm"
              />
            </div>
          )}

          <div className={isBulkMode ? 'md:col-span-3' : 'md:col-span-1'}>
            <button
              type="submit"
              disabled={isSaving || !newName.trim()}
              className="w-full h-full min-h-[42px] bg-amber-600 hover:bg-amber-700 text-white rounded-xl font-bold flex items-center justify-center gap-1.5 px-3 disabled:opacity-50 transition text-sm"
            >
              {isSaving ? <Loader2 className="animate-spin" size={18} /> : <Plus size={18} />}
              {isBulkMode ? 'Alles toevoegen' : ''}
            </button>
          </div>
        </div>
      </form>

      {/* Subgroup Filter Pills & Stock Status Filter */}
      <div className="space-y-2.5">
        <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
          {['All', ...availableGroups].map((grp) => (
            <button
              key={grp}
              onClick={() => {
                setSelectedGroup(grp);
                if (grp !== 'All') setNewCategory(grp);
              }}
              className={`px-3.5 py-1.5 rounded-full text-sm font-medium whitespace-nowrap transition ${
                selectedGroup === grp
                  ? 'bg-amber-600 text-white shadow-sm'
                  : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 border dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-700'
              }`}
            >
              {grp === 'All' ? 'Alle subgroepen' : grp}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-gray-500 dark:text-gray-400">Status:</span>
          {[
            { id: 'all', label: 'Alles' },
            { id: 'in_stock', label: '✓ Op voorraad' },
            { id: 'low', label: '⚠ Bijna op' },
            { id: 'out', label: '✕ Op / Bijkopen' }
          ].map((st) => (
            <button
              key={st.id}
              onClick={() => setStatusFilter(st.id)}
              className={`px-2.5 py-1 rounded-lg font-semibold transition ${
                statusFilter === st.id
                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                  : 'text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800'
              }`}
            >
              {st.label}
            </button>
          ))}
        </div>
      </div>

      {/* Grouped Pantry Lists */}
      {groupedSections.length === 0 ? (
        <div className="text-center py-14 bg-white dark:bg-gray-800/50 rounded-2xl border border-dashed dark:border-gray-700 text-gray-500 dark:text-gray-400">
          <FolderPlus size={44} className="mx-auto mb-2 text-amber-400 opacity-60" />
          <p className="font-medium">Geen producten in deze weergave.</p>
          <p className="text-sm mt-1">
            Voeg hierboven je kruiden, specerijen en andere keukenvoorraad toe.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {groupedSections.map(({ groupName, items }) => (
            <div
              key={groupName}
              className="bg-white dark:bg-gray-800 rounded-2xl border dark:border-gray-700 shadow-sm overflow-hidden"
            >
              <div className="px-5 py-3.5 bg-gray-50 dark:bg-gray-800/90 border-b dark:border-gray-700 flex items-center justify-between">
                <h3 className="font-bold text-lg dark:text-white flex items-center gap-2">
                  <span>{groupName}</span>
                  <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300">
                    {items.length}
                  </span>
                </h3>
                <button
                  type="button"
                  onClick={() => setNewCategory(groupName)}
                  className="text-xs text-amber-600 dark:text-amber-400 font-semibold hover:underline"
                >
                  + Hieraan toevoegen
                </button>
              </div>

              <div className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {items.map((item) => {
                  const statusObj = STATUS_META[item.status || 'in_stock'] || STATUS_META.in_stock;
                  return (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-2 p-2.5 rounded-xl border dark:border-gray-700/80 bg-gray-50/60 dark:bg-gray-900/40 hover:border-amber-400/60 transition"
                    >
                      <div className="min-w-0 flex-1">
                        <p
                          className={`font-semibold text-sm truncate ${
                            item.status === 'out'
                              ? 'line-through text-gray-400'
                              : 'dark:text-gray-100'
                          }`}
                        >
                          {item.name}
                        </p>
                        {item.quantity_note && (
                          <p className="text-xs text-gray-500 dark:text-gray-400 truncate">
                            {item.quantity_note}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 flex-shrink-0">
                        <button
                          type="button"
                          onClick={() => handleCycleStatus(item)}
                          title="Klik om voorraadstatus te wisselen"
                          className={`px-2 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 transition ${statusObj.badge}`}
                        >
                          {item.status === 'low' ? (
                            <AlertTriangle size={11} />
                          ) : item.status === 'out' ? (
                            <X size={11} />
                          ) : (
                            <Check size={11} />
                          )}
                          {statusObj.label}
                        </button>

                        <button
                          type="button"
                          onClick={() => handleDeleteItem(item.id)}
                          title="Verwijderen"
                          className="p-1.5 text-gray-400 hover:text-red-500 rounded-lg transition"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}