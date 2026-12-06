import { useState, useMemo } from 'react';
import { pb } from './pocketbaseClient';
import { getSingleFileUrl } from './pbCollections';
import {
  Snowflake, Plus, Trash2, Users, Calendar, ChefHat,
  ImagePlus, X, Loader2, Search, Minus, AlertCircle, BookOpen
} from 'lucide-react';
import imageCompression from 'browser-image-compression';

function getTodayISO() {
  return new Date().toISOString().split('T')[0];
}

function formatDutchDate(dateStr) {
  if (!dateStr) return 'Onbekende datum';
  const parsed = new Date(`${dateStr}T12:00:00`);
  if (isNaN(parsed.getTime())) return dateStr;
  return parsed.toLocaleDateString('nl-BE', {
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  });
}

function getDaysInFreezer(dateStr) {
  if (!dateStr) return null;
  const frozen = new Date(`${dateStr}T12:00:00`);
  if (isNaN(frozen.getTime())) return null;
  const now = new Date();
  const diffMs = now.getTime() - frozen.getTime();
  return Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
}

function formatAgeLabel(days) {
  if (days === null) return '';
  if (days === 0) return 'Vandaag ingevroren';
  if (days === 1) return '1 dag geleden';
  if (days < 14) return `${days} dagen geleden`;
  const weeks = Math.floor(days / 7);
  if (days < 60) return `${weeks} weken geleden`;
  const months = Math.floor(days / 30);
  return `${months} maanden geleden`;
}

export default function FreezerTab({
  recipes,
  freezerItems,
  setFreezerItems,
  onOpenRecipe,
  externalTriggerRecipe,
  onClearExternalTrigger
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [sortOrder, setSortOrder] = useState('oldest'); // 'oldest' (FIFO) | 'newest'
  const [isModalOpen, setIsModalOpen] = useState(Boolean(externalTriggerRecipe));
  const [entryType, setEntryType] = useState(externalTriggerRecipe ? 'recipe' : 'recipe'); // 'recipe' | 'impromptu'

  // Form states
  const [selectedRecipeId, setSelectedRecipeId] = useState(externalTriggerRecipe?.id || '');
  const [recipeSearch, setRecipeSearch] = useState('');
  const [impromptuTitle, setImpromptuTitle] = useState('');
  const [servings, setServings] = useState(externalTriggerRecipe?.servings || 2);
  const [frozenDate, setFrozenDate] = useState(getTodayISO());
  const [notes, setNotes] = useState('');
  const [photoFile, setPhotoFile] = useState(null);
  const [photoPreview, setPhotoPreview] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  // Sync if opened directly from a Recipe detail view
  if (externalTriggerRecipe && !isModalOpen) {
    setSelectedRecipeId(externalTriggerRecipe.id);
    setServings(externalTriggerRecipe.servings || 2);
    setEntryType('recipe');
    setFrozenDate(getTodayISO());
    setNotes('');
    setIsModalOpen(true);
    if (onClearExternalTrigger) onClearExternalTrigger();
  }

  const recipeMap = useMemo(() => {
    const map = new Map();
    recipes.forEach((r) => map.set(r.id, r));
    return map;
  }, [recipes]);

  function openAddModal(defaultType = 'recipe') {
    setEntryType(defaultType);
    setSelectedRecipeId(recipes[0]?.id || '');
    setRecipeSearch('');
    setImpromptuTitle('');
    setServings(2);
    setFrozenDate(getTodayISO());
    setNotes('');
    setPhotoFile(null);
    setPhotoPreview('');
    setIsModalOpen(true);
  }

  async function handlePhotoSelect(file) {
    if (!file || !file.type.startsWith('image/')) return;
    try {
      const compressed = await imageCompression(file, {
        maxSizeMB: 1,
        maxWidthOrHeight: 1200,
        useWebWorker: true
      });
      setPhotoFile(compressed);
      setPhotoPreview(URL.createObjectURL(compressed));
    } catch (err) {
      console.error('Fout bij comprimeren foto:', err);
    }
  }

  function handlePastePhoto(e) {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          handlePhotoSelect(file);
          break;
        }
      }
    }
  }

  async function handleSaveFreezerItem(e) {
    e.preventDefault();
    let finalTitle = '';
    let finalRecipeId = '';

    if (entryType === 'recipe') {
      const chosen = recipeMap.get(selectedRecipeId);
      if (!chosen) return alert('Kies eerst een recept uit de lijst.');
      finalTitle = chosen.title;
      finalRecipeId = chosen.id;
    } else {
      if (!impromptuTitle.trim()) return alert('Vul een naam in voor de maaltijd.');
      finalTitle = impromptuTitle.trim();
    }

    setIsSaving(true);
    try {
      const formData = new FormData();
      formData.append('recipe_id', finalRecipeId);
      formData.append('title', finalTitle);
      formData.append('servings', Math.max(1, Number(servings) || 1));
      formData.append('frozen_date', frozenDate || getTodayISO());
      formData.append('notes', notes.trim());
      if (entryType === 'impromptu' && photoFile) {
        formData.append('image', photoFile);
      }

      const created = await pb.collection('freezer_items').create(formData);
      setFreezerItems((prev) => [created, ...prev]);
      setIsModalOpen(false);
    } catch (err) {
      console.error('Opslaan in diepvries mislukt:', err);
      alert('Kon item niet opslaan in diepvries: ' + err.message);
    } finally {
      setIsSaving(false);
    }
  }

  async function handleUpdateServings(item, delta) {
    const nextServings = (Number(item.servings) || 1) + delta;
    if (nextServings <= 0) {
      return handleRemoveItem(item.id, true);
    }
    try {
      const updated = await pb.collection('freezer_items').update(item.id, {
        servings: nextServings
      });
      setFreezerItems((prev) => prev.map((it) => (it.id === item.id ? updated : it)));
    } catch (err) {
      console.error('Aantal personen bijwerken mislukt:', err);
    }
  }

  async function handleRemoveItem(id, skipConfirm = false) {
    if (!skipConfirm && !confirm('Deze portie uit de diepvries verwijderen?')) return;
    try {
      await pb.collection('freezer_items').delete(id);
      setFreezerItems((prev) => prev.filter((it) => it.id !== id));
    } catch (err) {
      console.error('Verwijderen mislukt:', err);
    }
  }

  // Count batches per dish title so duplicate dishes made on different days are clearly indicated
  const dishBatchStats = useMemo(() => {
    const stats = new Map();
    freezerItems.forEach((item) => {
      const key = (item.recipe_id || item.title || '').trim().toLowerCase();
      const prev = stats.get(key) || { count: 0, totalServings: 0 };
      stats.set(key, {
        count: prev.count + 1,
        totalServings: prev.totalServings + (Number(item.servings) || 1)
      });
    });
    return stats;
  }, [freezerItems]);

  const filteredAndSortedItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = freezerItems.filter((item) => {
      if (!q) return true;
      return (
        (item.title || '').toLowerCase().includes(q) ||
        (item.notes || '').toLowerCase().includes(q) ||
        (item.frozen_date || '').includes(q)
      );
    });

    return [...list].sort((a, b) => {
      const dateA = a.frozen_date || a.created || '';
      const dateB = b.frozen_date || b.created || '';
      return sortOrder === 'oldest'
        ? dateA.localeCompare(dateB)
        : dateB.localeCompare(dateA);
    });
  }, [freezerItems, searchQuery, sortOrder]);

  const totalServingsCount = useMemo(
    () => freezerItems.reduce((sum, item) => sum + (Number(item.servings) || 1), 0),
    [freezerItems]
  );

  const selectableRecipes = useMemo(() => {
    const q = recipeSearch.trim().toLowerCase();
    if (!q) return recipes;
    return recipes.filter((r) => (r.title || '').toLowerCase().includes(q));
  }, [recipes, recipeSearch]);

  return (
    <div className="space-y-6">
      {/* Header & Stats */}
      <div className="bg-white dark:bg-gray-800 rounded-2xl p-5 border dark:border-gray-700 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-3 rounded-xl bg-sky-100 dark:bg-sky-900/40 text-sky-600 dark:text-sky-400">
            <Snowflake size={28} />
          </div>
          <div>
            <h2 className="text-2xl font-bold dark:text-white">In de Diepvries</h2>
            <p className="text-sm text-gray-500 dark:text-gray-400">
              <strong className="text-sky-600 dark:text-sky-400">{totalServingsCount}</strong>{' '}
              {totalServingsCount === 1 ? 'persoon/portie' : 'personen/porties'} verdeeld over{' '}
              <strong>{freezerItems.length}</strong>{' '}
              {freezerItems.length === 1 ? 'bakje' : 'bakjes'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => openAddModal('recipe')}
            className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2.5 rounded-xl font-semibold flex items-center gap-2 transition text-sm"
          >
            <BookOpen size={18} /> Recept invriezen
          </button>
          <button
            onClick={() => openAddModal('impromptu')}
            className="bg-sky-600 hover:bg-sky-700 text-white px-4 py-2.5 rounded-xl font-semibold flex items-center gap-2 transition text-sm"
          >
            <Plus size={18} /> Impromptu maaltijd
          </button>
        </div>
      </div>

      {/* Search & Sort Bar */}
      <div className="flex flex-col sm:flex-row gap-3 justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-2.5 text-gray-400" size={18} />
          <input
            type="text"
            placeholder="Zoek in diepvries op gerecht of notitie..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-8 py-2 border dark:border-gray-700 rounded-xl bg-white dark:bg-gray-800 dark:text-white outline-none focus:ring-2 focus:ring-sky-500 text-sm"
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

        <div className="flex items-center gap-2 text-sm">
          <span className="text-gray-500 dark:text-gray-400 text-xs">Sorteren:</span>
          <button
            onClick={() => setSortOrder('oldest')}
            className={`px-3 py-1.5 rounded-lg font-medium transition ${
              sortOrder === 'oldest'
                ? 'bg-sky-100 text-sky-800 dark:bg-sky-900/50 dark:text-sky-300'
                : 'text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800'
            }`}
          >
            Oudste eerst (eerst opmaken)
          </button>
          <button
            onClick={() => setSortOrder('newest')}
            className={`px-3 py-1.5 rounded-lg font-medium transition ${
              sortOrder === 'newest'
                ? 'bg-sky-100 text-sky-800 dark:bg-sky-900/50 dark:text-sky-300'
                : 'text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800'
            }`}
          >
            Nieuwste eerst
          </button>
        </div>
      </div>

      {/* Freezer Items Grid */}
      {filteredAndSortedItems.length === 0 ? (
        <div className="text-center py-16 bg-white dark:bg-gray-800/50 rounded-2xl border border-dashed dark:border-gray-700 text-gray-500 dark:text-gray-400">
          <Snowflake size={48} className="mx-auto mb-3 text-sky-400 opacity-50" />
          <p className="text-lg font-medium">Geen maaltijden gevonden in de diepvries.</p>
          <p className="text-sm mt-1">
            Voeg een recept of een snelle foto van een restje toe om bij te houden wat je nog hebt.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredAndSortedItems.map((item) => {
            const linkedRecipe = item.recipe_id ? recipeMap.get(item.recipe_id) : null;
            const itemImageUrl = getSingleFileUrl(item, 'image') || linkedRecipe?.image_url || '';
            const daysOld = getDaysInFreezer(item.frozen_date);
            const isOld = daysOld !== null && daysOld >= 90;
            const batchKey = (item.recipe_id || item.title || '').trim().toLowerCase();
            const batchInfo = dishBatchStats.get(batchKey);

            return (
              <div
                key={item.id}
                className="bg-white dark:bg-gray-800 rounded-2xl border dark:border-gray-700 shadow-sm overflow-hidden flex flex-col justify-between"
              >
                <div>
                  {/* Image Banner */}
                  <div className="h-40 bg-sky-50 dark:bg-sky-950/40 relative flex items-center justify-center overflow-hidden">
                    {itemImageUrl ? (
                      <img
                        src={itemImageUrl}
                        alt={item.title}
                        loading="lazy"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Snowflake size={44} className="text-sky-300 dark:text-sky-800" />
                    )}

                    {/* Badge: Recept vs Impromptu */}
                    <span
                      className={`absolute top-3 left-3 text-xs font-bold px-2.5 py-1 rounded-full backdrop-blur-sm ${
                        linkedRecipe
                          ? 'bg-emerald-600/90 text-white'
                          : 'bg-sky-600/90 text-white'
                      }`}
                    >
                      {linkedRecipe ? 'Recept' : 'Impromptu'}
                    </span>

                    {/* Multiple batches indicator */}
                    {batchInfo && batchInfo.count > 1 && (
                      <span
                        className="absolute bottom-2.5 left-3 bg-black/70 text-white text-xs font-semibold px-2.5 py-0.5 rounded-md backdrop-blur-sm"
                        title="Dit gerecht zit meerdere keren in de diepvries van verschillende dagen"
                      >
                        {batchInfo.count}x in vriezer ({batchInfo.totalServings} pers. totaal)
                      </span>
                    )}

                    {/* Delete button */}
                    <button
                      onClick={() => handleRemoveItem(item.id)}
                      title="Uit diepvries halen / verwijderen"
                      className="absolute top-3 right-3 p-1.5 rounded-full bg-black/55 hover:bg-red-600 text-white transition"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>

                  {/* Card Info */}
                  <div className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-bold text-lg dark:text-white leading-snug">
                        {item.title}
                      </h3>
                    </div>

                    {/* Date & Age Row */}
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="flex items-center gap-1 text-gray-600 dark:text-gray-300 bg-gray-100 dark:bg-gray-700/70 px-2.5 py-1 rounded-lg font-medium">
                        <Calendar size={13} className="text-sky-500" />
                        {formatDutchDate(item.frozen_date)}
                      </span>
                      {daysOld !== null && (
                        <span
                          className={`px-2.5 py-1 rounded-lg font-semibold flex items-center gap-1 ${
                            isOld
                              ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                              : 'bg-sky-50 text-sky-700 dark:bg-sky-900/30 dark:text-sky-300'
                          }`}
                        >
                          {isOld && <AlertCircle size={12} />}
                          {formatAgeLabel(daysOld)}
                        </span>
                      )}
                    </div>

                    {item.notes && (
                      <p className="text-xs text-gray-500 dark:text-gray-400 bg-gray-50 dark:bg-gray-900/50 p-2 rounded-lg">
                        {item.notes}
                      </p>
                    )}
                  </div>
                </div>

                {/* Bottom Controls: Portions Stepper & Link to Recipe */}
                <div className="px-4 py-3 bg-gray-50 dark:bg-gray-800/90 border-t dark:border-gray-700 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Users size={16} className="text-sky-600 dark:text-sky-400" />
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleUpdateServings(item, -1)}
                        className="w-7 h-7 rounded-lg bg-white dark:bg-gray-700 border dark:border-gray-600 flex items-center justify-center hover:bg-gray-100 dark:hover:bg-gray-600 font-bold"
                        title="1 portie uithalen"
                      >
                        <Minus size={14} />
                      </button>
                      <span className="font-bold text-sm px-1.5 dark:text-white">
                        {item.servings || 1} pers.
                      </span>
                      <button
                        type="button"
                        onClick={() => handleUpdateServings(item, 1)}
                        className="w-7 h-7 rounded-lg bg-white dark:bg-gray-700 border dark:border-gray-600 flex items-center justify-center hover:bg-gray-100 dark:hover:bg-gray-600 font-bold"
                        title="1 portie toevoegen"
                      >
                        <Plus size={14} />
                      </button>
                    </div>
                  </div>

                  {linkedRecipe && (
                    <button
                      type="button"
                      onClick={() => onOpenRecipe(linkedRecipe)}
                      className="text-xs font-bold text-emerald-600 dark:text-emerald-400 hover:underline flex items-center gap-1"
                    >
                      <ChefHat size={14} /> Bekijk recept
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ADD TO FREEZER MODAL */}
      {isModalOpen && (
        <div
          onClick={() => setIsModalOpen(false)}
          className="fixed inset-0 bg-black/70 flex items-center justify-center p-4 z-[120]"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white dark:bg-gray-900 dark:text-white rounded-2xl p-6 w-full max-w-lg border dark:border-gray-800 shadow-2xl space-y-5"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-xl font-bold flex items-center gap-2">
                <Snowflake className="text-sky-500" size={22} /> Toevoegen aan diepvries
              </h3>
              <button
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 rounded-full hover:bg-gray-100 dark:hover:bg-gray-800"
              >
                <X size={20} />
              </button>
            </div>

            {/* Mode Switch */}
            <div className="flex gap-2 bg-gray-100 dark:bg-gray-800 p-1 rounded-xl">
              <button
                type="button"
                onClick={() => setEntryType('recipe')}
                className={`flex-1 py-2 rounded-lg text-sm font-semibold transition ${
                  entryType === 'recipe'
                    ? 'bg-white dark:bg-gray-700 text-emerald-600 dark:text-emerald-400 shadow-sm'
                    : 'text-gray-500'
                }`}
              >
                Bestaand recept
              </button>
              <button
                type="button"
                onClick={() => setEntryType('impromptu')}
                className={`flex-1 py-2 rounded-lg text-sm font-semibold transition ${
                  entryType === 'impromptu'
                    ? 'bg-white dark:bg-gray-700 text-sky-600 dark:text-sky-400 shadow-sm'
                    : 'text-gray-500'
                }`}
              >
                Impromptu maaltijd + foto
              </button>
            </div>

            <form onSubmit={handleSaveFreezerItem} className="space-y-4">
              {entryType === 'recipe' ? (
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-gray-500">
                    Kies recept *
                  </label>
                  <input
                    type="text"
                    placeholder="Filter recepten..."
                    value={recipeSearch}
                    onChange={(e) => setRecipeSearch(e.target.value)}
                    className="w-full px-3 py-2 text-sm border dark:border-gray-700 rounded-xl dark:bg-gray-800 outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                  <select
                    value={selectedRecipeId}
                    onChange={(e) => setSelectedRecipeId(e.target.value)}
                    className="w-full p-3 border dark:border-gray-700 rounded-xl dark:bg-gray-800 outline-none focus:ring-2 focus:ring-emerald-500 text-sm font-medium"
                  >
                    <option value="">-- Selecteer een recept --</option>
                    {selectableRecipes.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.title}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-gray-500 mb-1">
                      Naam van de maaltijd / restje *
                    </label>
                    <input
                      type="text"
                      placeholder="bv. Verse tomatensoep, Restje stoofvlees..."
                      value={impromptuTitle}
                      onChange={(e) => setImpromptuTitle(e.target.value)}
                      className="w-full p-3 border dark:border-gray-700 rounded-xl dark:bg-gray-800 outline-none focus:ring-2 focus:ring-sky-500"
                    />
                  </div>

                  {/* Photo upload / paste */}
                  <div
                    tabIndex={0}
                    onPaste={handlePastePhoto}
                    className="border-2 border-dashed border-gray-300 dark:border-gray-700 rounded-xl p-4 text-center bg-gray-50 dark:bg-gray-800 focus:border-sky-500 outline-none"
                  >
                    {photoPreview ? (
                      <div className="relative inline-block">
                        <img
                          src={photoPreview}
                          alt="Voorbeeld"
                          className="h-32 rounded-lg object-cover mx-auto"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            setPhotoFile(null);
                            setPhotoPreview('');
                          }}
                          className="absolute -top-2 -right-2 bg-red-600 text-white p-1 rounded-full shadow"
                        >
                          <X size={14} />
                        </button>
                      </div>
                    ) : (
                      <label className="cursor-pointer flex flex-col items-center gap-1 text-sky-600 dark:text-sky-400 text-sm font-semibold">
                        <ImagePlus size={26} />
                        <span>Klik om een foto te kiezen of plak met Ctrl+V</span>
                        <input
                          type="file"
                          accept="image/*"
                          capture="environment"
                          className="hidden"
                          onChange={(e) => handlePhotoSelect(e.target.files?.[0])}
                        />
                      </label>
                    )}
                  </div>
                </div>
              )}

              {/* Servings & Date */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-500 mb-1">
                    Aantal personen
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="50"
                    value={servings}
                    onChange={(e) => setServings(parseInt(e.target.value) || 1)}
                    className="w-full p-2.5 border dark:border-gray-700 rounded-xl dark:bg-gray-800 outline-none focus:ring-2 focus:ring-sky-500 font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-500 mb-1">
                    Ingevroren op
                  </label>
                  <input
                    type="date"
                    value={frozenDate}
                    onChange={(e) => setFrozenDate(e.target.value)}
                    className="w-full p-2.5 border dark:border-gray-700 rounded-xl dark:bg-gray-800 outline-none focus:ring-2 focus:ring-sky-500 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-500 mb-1">
                  Opmerking (optioneel)
                </label>
                <input
                  type="text"
                  placeholder="bv. Bovenste lade, zonder rijst, glazen bakje..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full p-2.5 border dark:border-gray-700 rounded-xl dark:bg-gray-800 outline-none focus:ring-2 focus:ring-sky-500 text-sm"
                />
              </div>

              <button
                type="submit"
                disabled={isSaving}
                className="w-full bg-sky-600 hover:bg-sky-700 text-white py-3 rounded-xl font-bold flex items-center justify-center gap-2 disabled:opacity-50 transition"
              >
                {isSaving ? <Loader2 className="animate-spin" size={18} /> : <Snowflake size={18} />}
                In diepvries opslaan
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}