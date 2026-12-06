import { useState, useEffect, useMemo } from 'react';
import { pb } from './pocketbaseClient';
import { getSingleFileUrl } from './pbCollections';
import { QRCodeSVG } from './qrCodeGenerator.jsx';
import { BarcodeSVG } from './barcodeGenerator.jsx';
import { parseCodeFromImage } from './codeScanner';
import {
  QrCode, Barcode, Plus, Trash2, Edit2, X, Sun, ImagePlus,
  Loader2, Search, CreditCard, CheckCircle2, Sparkles
} from 'lucide-react';
import imageCompression from 'browser-image-compression';

const CARD_COLORS = [
  { id: 'emerald', label: 'Groen', bg: 'from-emerald-600 to-teal-700' },
  { id: 'blue', label: 'Blauw', bg: 'from-blue-600 to-indigo-700' },
  { id: 'red', label: 'Rood', bg: 'from-rose-600 to-red-700' },
  { id: 'amber', label: 'Oranje', bg: 'from-amber-500 to-orange-600' },
  { id: 'purple', label: 'Paars', bg: 'from-purple-600 to-violet-700' },
  { id: 'slate', label: 'Donker', bg: 'from-slate-700 to-gray-900' }
];

function getCardGradient(colorId) {
  return CARD_COLORS.find((c) => c.id === colorId)?.bg || CARD_COLORS[0].bg;
}

function resolveCodeType(card) {
  if (card?.code_type === 'barcode' || card?.code_type === 'qr') {
    return card.code_type;
  }
  const code = (card?.card_code || '').trim();
  return /^\d{6,20}$/.test(code) ? 'barcode' : 'qr';
}

export default function LoyaltyCardsTab({ loyaltyCards, setLoyaltyCards }) {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeScanCard, setActiveScanCard] = useState(null);
  const [isFormOpen, setIsFormOpen] = useState(false);

  // Form states
  const [editingCard, setEditingCard] = useState(null);
  const [storeName, setStoreName] = useState('');
  const [cardCode, setCardCode] = useState('');
  const [codeType, setCodeType] = useState('barcode'); // 'barcode' | 'qr'
  const [color, setColor] = useState('emerald');
  const [notes, setNotes] = useState('');
  const [imageFile, setImageFile] = useState(null);
  const [imagePreview, setImagePreview] = useState('');
  const [isScanningImage, setIsScanningImage] = useState(false);
  const [scanFeedback, setScanFeedback] = useState(null); // { type: 'success' | 'warn', text: string }
  const [isSaving, setIsSaving] = useState(false);

  // Max brightness / Wake Lock in scan mode
  useEffect(() => {
    if (!activeScanCard) return;

    let wakeLock = null;
    const enableMaxVisibility = async () => {
      try {
        if ('wakeLock' in navigator) {
          wakeLock = await navigator.wakeLock.request('screen');
        }
      } catch (err) {
        console.debug('Wake Lock niet beschikbaar:', err);
      }
    };

    enableMaxVisibility();

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setActiveScanCard(null);
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      if (wakeLock) {
        wakeLock.release().catch(() => {});
      }
    };
  }, [activeScanCard]);

  function openNewCardForm() {
    setEditingCard(null);
    setStoreName('');
    setCardCode('');
    setCodeType('barcode');
    setColor('emerald');
    setNotes('');
    setImageFile(null);
    setImagePreview('');
    setScanFeedback(null);
    setIsFormOpen(true);
  }

  function openEditCardForm(card, e) {
    if (e) e.stopPropagation();
    setEditingCard(card);
    setStoreName(card.store_name || '');
    setCardCode(card.card_code || '');
    setCodeType(resolveCodeType(card));
    setColor(card.color || 'emerald');
    setNotes(card.notes || '');
    setImageFile(null);
    setImagePreview(getSingleFileUrl(card, 'image'));
    setScanFeedback(null);
    setIsFormOpen(true);
  }

  function handleCodeInputChange(val) {
    setCardCode(val);
    if (!editingCard) {
      const trimmed = val.trim();
      if (/^https?:\/\//i.test(trimmed)) {
        setCodeType('qr');
      } else if (/^\d{6,20}$/.test(trimmed)) {
        setCodeType('barcode');
      }
    }
  }

  async function handleImageUpload(file) {
    if (!file || !file.type.startsWith('image/')) return;
    setScanFeedback(null);
    setIsScanningImage(true);

    try {
      // Compress for storage preview while parsing the original sharp image first
      const [parsedResult, compressed] = await Promise.all([
        parseCodeFromImage(file).catch((err) => {
          console.error('Code parsen uit afbeelding mislukt:', err);
          return null;
        }),
        imageCompression(file, {
          maxSizeMB: 1,
          maxWidthOrHeight: 1400,
          useWebWorker: true
        })
      ]);

      setImageFile(compressed);
      setImagePreview(URL.createObjectURL(compressed));

      if (parsedResult?.code) {
        setCardCode(parsedResult.code);
        setCodeType(parsedResult.codeType);
        if (!storeName.trim() && parsedResult.storeName) {
          setStoreName(parsedResult.storeName);
        }
        setScanFeedback({
          type: 'success',
          text: `${
            parsedResult.codeType === 'qr' ? 'QR-code' : 'Streepjescode'
          } uitgelezen: ${parsedResult.code}`
        });
      } else {
        setScanFeedback({
          type: 'warn',
          text: 'Geen code automatisch herkend; originele afbeelding blijft wel bewaard.'
        });
      }
    } catch (err) {
      console.error('Afbeelding verwerken mislukt:', err);
    } finally {
      setIsScanningImage(false);
    }
  }

  function handlePasteImage(e) {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          handleImageUpload(file);
          break;
        }
      }
    }
  }

  async function handleSaveCard(e) {
    e.preventDefault();
    if (!storeName.trim()) return alert('Vul een winkelnaam in.');
    if (!cardCode.trim() && !imageFile && !imagePreview) {
      return alert('Vul een kaartnummer in of upload een afbeelding van de kaart.');
    }

    setIsSaving(true);
    try {
      const formData = new FormData();
      formData.append('store_name', storeName.trim());
      formData.append('card_code', cardCode.trim());
      formData.append('code_type', codeType);
      formData.append('color', color);
      formData.append('notes', notes.trim());
      if (imageFile) {
        formData.append('image', imageFile);
      }

      if (editingCard) {
        const updated = await pb.collection('loyalty_cards').update(editingCard.id, formData);
        setLoyaltyCards((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      } else {
        const created = await pb.collection('loyalty_cards').create(formData);
        setLoyaltyCards((prev) => [created, ...prev]);
      }
      setIsFormOpen(false);
    } catch (err) {
      console.error('Klantenkaart opslaan mislukt:', err);
      alert('Opslaan mislukt: ' + err.message);
    } finally {
      setIsSaving(false);
    }
  }

  async function handleDeleteCard(id, e) {
    if (e) e.stopPropagation();
    if (!confirm('Deze klantenkaart verwijderen?')) return;
    try {
      await pb.collection('loyalty_cards').delete(id);
      setLoyaltyCards((prev) => prev.filter((c) => c.id !== id));
      if (activeScanCard?.id === id) setActiveScanCard(null);
    } catch (err) {
      console.error('Verwijderen mislukt:', err);
    }
  }

  const filteredCards = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return loyaltyCards
      .filter((card) => {
        if (!q) return true;
        return (
          (card.store_name || '').toLowerCase().includes(q) ||
          (card.card_code || '').toLowerCase().includes(q) ||
          (card.notes || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => (a.store_name || '').localeCompare(b.store_name || '', 'nl'));
  }, [loyaltyCards, searchQuery]);

  const activeScanType = activeScanCard ? resolveCodeType(activeScanCard) : 'qr';

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white dark:bg-gray-800 rounded-2xl p-5 border dark:border-gray-700 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-3 rounded-xl bg-purple-100 dark:bg-purple-900/40 text-purple-600 dark:text-purple-400">
            <Barcode size={28} />
          </div>
          <div>
            <h2 className="text-2xl font-bold dark:text-white">Klantenkaarten</h2>
            <p className="text-sm text-gray-500 dark:text-gray-400">
              Tik op een kaart voor brede streepjescode- of QR-weergave op maximale helderheid
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="relative flex-1 md:w-64">
            <Search className="absolute left-3 top-2.5 text-gray-400" size={18} />
            <input
              type="text"
              placeholder="Zoek winkel..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-8 py-2 border dark:border-gray-700 rounded-xl bg-gray-50 dark:bg-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-purple-500 text-sm"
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

          <button
            onClick={openNewCardForm}
            className="bg-purple-600 hover:bg-purple-700 text-white px-4 py-2 rounded-xl font-semibold flex items-center gap-2 transition text-sm whitespace-nowrap"
          >
            <Plus size={18} /> Kaart toevoegen
          </button>
        </div>
      </div>

      {/* Cards Grid */}
      {filteredCards.length === 0 ? (
        <div className="text-center py-16 bg-white dark:bg-gray-800/50 rounded-2xl border border-dashed dark:border-gray-700 text-gray-500 dark:text-gray-400">
          <CreditCard size={48} className="mx-auto mb-3 text-purple-400 opacity-50" />
          <p className="text-lg font-medium">Nog geen klantenkaarten opgeslagen.</p>
          <p className="text-sm mt-1">
            Voeg je klantenkaarten toe of upload een foto — de QR- of streepjescode wordt direct
            uitgelezen.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredCards.map((card) => {
            const cardImg = getSingleFileUrl(card, 'image');
            const type = resolveCodeType(card);
            return (
              <div
                key={card.id}
                onClick={() => setActiveScanCard(card)}
                className={`bg-gradient-to-br ${getCardGradient(
                  card.color
                )} text-white rounded-2xl p-5 shadow-md hover:shadow-xl hover:-translate-y-0.5 transition cursor-pointer flex flex-col justify-between min-h-[185px] relative group`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-xl font-bold tracking-tight">{card.store_name}</h3>
                    {card.notes && (
                      <p className="text-xs text-white/80 mt-0.5 line-clamp-1">{card.notes}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-1 opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition">
                    <button
                      type="button"
                      onClick={(e) => openEditCardForm(card, e)}
                      className="p-1.5 rounded-lg bg-white/20 hover:bg-white/30"
                      title="Bewerken"
                    >
                      <Edit2 size={14} />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => handleDeleteCard(card.id, e)}
                      className="p-1.5 rounded-lg bg-white/20 hover:bg-red-500"
                      title="Verwijderen"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>

                {/* Wide Barcode Strip OR QR Layout */}
                {card.card_code && type === 'barcode' ? (
                  <div className="mt-4 space-y-1.5">
                    <div className="w-full bg-white px-2 py-2 rounded-xl shadow-sm overflow-hidden">
                      <BarcodeSVG value={card.card_code} height={46} />
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-white/85">
                      <span className="font-mono font-semibold tracking-wider truncate">
                        {card.card_code}
                      </span>
                      <span className="uppercase tracking-wider opacity-80">Tik voor max</span>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-end justify-between gap-3 mt-6">
                    <div className="min-w-0">
                      <span className="text-[11px] uppercase tracking-wider text-white/75 block">
                        QR-code • Tik om te scannen
                      </span>
                      <span className="font-mono text-sm font-semibold tracking-wider truncate block">
                        {card.card_code || 'Afbeelding-kaart'}
                      </span>
                    </div>

                    <div className="bg-white p-1.5 rounded-xl shadow flex-shrink-0">
                      {card.card_code ? (
                        <QRCodeSVG value={card.card_code} size={50} />
                      ) : cardImg ? (
                        <img src={cardImg} alt="" className="w-12 h-12 object-cover rounded" />
                      ) : (
                        <QrCode size={48} className="text-black" />
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* MAX BRIGHTNESS SCAN MODAL */}
      {activeScanCard && (
        <div
          onClick={() => setActiveScanCard(null)}
          style={{ filter: 'brightness(1.15) contrast(1.1)' }}
          className="fixed inset-0 bg-white text-black z-[200] flex flex-col items-center justify-between p-4 sm:p-6 select-none"
        >
          <div className="w-full max-w-3xl flex items-center justify-between">
            <div className="flex items-center gap-2 bg-amber-100 text-amber-900 px-3 py-1.5 rounded-full text-xs font-bold">
              <Sun size={16} className="text-amber-600" />
              Maximale schermhelderheid actief
            </div>
            <button
              type="button"
              onClick={() => setActiveScanCard(null)}
              className="p-2.5 rounded-full bg-gray-100 hover:bg-gray-200 text-black transition"
              title="Sluiten"
            >
              <X size={24} />
            </button>
          </div>

          <div
            onClick={(e) => e.stopPropagation()}
            className="flex flex-col items-center text-center w-full max-w-3xl space-y-6 my-auto"
          >
            <div>
              <h2 className="text-3xl sm:text-4xl font-extrabold text-black tracking-tight">
                {activeScanCard.store_name}
              </h2>
              {activeScanCard.notes && (
                <p className="text-sm text-gray-600 mt-1">{activeScanCard.notes}</p>
              )}
            </div>

            {activeScanCard.card_code && activeScanType === 'barcode' && (
              <div className="w-full px-2 sm:px-6 py-6 bg-white rounded-3xl border-2 border-gray-200 shadow-lg flex flex-col items-center justify-center">
                <BarcodeSVG value={activeScanCard.card_code} height={175} />
              </div>
            )}

            {activeScanCard.card_code && activeScanType === 'qr' && (
              <div className="p-5 bg-white rounded-3xl border-2 border-gray-200 shadow-lg flex items-center justify-center">
                <QRCodeSVG value={activeScanCard.card_code} size={260} />
              </div>
            )}

            {!activeScanCard.card_code && getSingleFileUrl(activeScanCard, 'image') && (
              <div className="p-3 bg-white rounded-2xl border border-gray-200 shadow max-w-full">
                <img
                  src={getSingleFileUrl(activeScanCard, 'image')}
                  alt={activeScanCard.store_name}
                  className="max-h-64 object-contain mx-auto"
                />
              </div>
            )}

            {activeScanCard.card_code && (
              <div className="bg-gray-100 px-6 py-3 rounded-xl">
                <p className="font-mono text-xl sm:text-2xl font-bold tracking-widest text-black break-all">
                  {activeScanCard.card_code}
                </p>
              </div>
            )}
          </div>

          <p className="text-xs text-gray-500 text-center">
            Tik ergens buiten de code om te sluiten • Tip: zet je telefoonhelderheid op 100% voor
            optische kassascanners
          </p>
        </div>
      )}

      {/* ADD / EDIT LOYALTY CARD MODAL */}
      {isFormOpen && (
        <div
          onClick={() => setIsFormOpen(false)}
          className="fixed inset-0 bg-black/70 flex items-center justify-center p-4 z-[120] overflow-y-auto"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white dark:bg-gray-900 dark:text-white rounded-2xl p-6 w-full max-w-lg border dark:border-gray-800 shadow-2xl space-y-4 my-8"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-xl font-bold">
                {editingCard ? 'Klantenkaart bewerken' : 'Nieuwe klantenkaart'}
              </h3>
              <button
                onClick={() => setIsFormOpen(false)}
                className="p-1.5 rounded-full hover:bg-gray-100 dark:hover:bg-gray-800"
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSaveCard} className="space-y-4">
              {/* Upload / Paste Photo to Auto-Parse Barcode or QR */}
              <div
                tabIndex={0}
                onPaste={handlePasteImage}
                className="border-2 border-dashed border-purple-300 dark:border-purple-800/70 rounded-xl p-3.5 text-center bg-purple-50/40 dark:bg-purple-950/20 focus:border-purple-500 outline-none relative"
              >
                {isScanningImage ? (
                  <div className="py-4 flex flex-col items-center gap-2 text-purple-600 dark:text-purple-400">
                    <Loader2 className="animate-spin" size={26} />
                    <span className="text-xs font-bold">
                      Streepjescode / QR-code uitlezen uit afbeelding...
                    </span>
                  </div>
                ) : imagePreview ? (
                  <div className="space-y-2">
                    <div className="relative inline-block">
                      <img
                        src={imagePreview}
                        alt="Kaartafbeelding"
                        className="h-24 rounded-lg object-contain mx-auto border dark:border-gray-700"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setImageFile(null);
                          setImagePreview('');
                          setScanFeedback(null);
                        }}
                        className="absolute -top-2 -right-2 bg-red-600 text-white p-1 rounded-full shadow"
                        title="Afbeelding verwijderen"
                      >
                        <X size={12} />
                      </button>
                    </div>
                  </div>
                ) : (
                  <label className="cursor-pointer flex flex-col items-center gap-1.5 text-purple-700 dark:text-purple-300 text-xs font-semibold py-2">
                    <div className="flex items-center gap-1.5">
                      <ImagePlus size={20} />
                      <Sparkles size={16} />
                    </div>
                    <span>
                      Upload foto of screenshot van kaart (of Ctrl+V) om code direct uit te lezen
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => handleImageUpload(e.target.files?.[0])}
                    />
                  </label>
                )}

                {scanFeedback && (
                  <p
                    className={`mt-2 text-xs font-semibold flex items-center justify-center gap-1 ${
                      scanFeedback.type === 'success'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {scanFeedback.type === 'success' && <CheckCircle2 size={14} />}
                    {scanFeedback.text}
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-500 mb-1">
                  Winkelnaam *
                </label>
                <input
                  type="text"
                  placeholder="bv. Colruyt Xtra, Delhaize, Kruidvat..."
                  value={storeName}
                  onChange={(e) => setStoreName(e.target.value)}
                  className="w-full p-3 border dark:border-gray-700 rounded-xl dark:bg-gray-800 outline-none focus:ring-2 focus:ring-purple-500 font-semibold"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-500 mb-1">
                  Kaartnummer / uitgelezen code
                </label>
                <input
                  type="text"
                  placeholder="bv. 2849103849201"
                  value={cardCode}
                  onChange={(e) => handleCodeInputChange(e.target.value)}
                  className="w-full p-3 border dark:border-gray-700 rounded-xl dark:bg-gray-800 outline-none focus:ring-2 focus:ring-purple-500 font-mono text-sm"
                />
              </div>

              {/* Code Type Switch */}
              <div>
                <label className="block text-xs font-semibold text-gray-500 mb-1">Codetype</label>
                <div className="flex gap-2 bg-gray-100 dark:bg-gray-800 p-1 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setCodeType('barcode')}
                    className={`flex-1 py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition ${
                      codeType === 'barcode'
                        ? 'bg-white dark:bg-gray-700 text-purple-600 dark:text-purple-400 shadow-sm'
                        : 'text-gray-500'
                    }`}
                  >
                    <Barcode size={16} /> Streepjescode (1D)
                  </button>
                  <button
                    type="button"
                    onClick={() => setCodeType('qr')}
                    className={`flex-1 py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition ${
                      codeType === 'qr'
                        ? 'bg-white dark:bg-gray-700 text-purple-600 dark:text-purple-400 shadow-sm'
                        : 'text-gray-500'
                    }`}
                  >
                    <QrCode size={16} /> QR-code (2D)
                  </button>
                </div>
              </div>

              {/* Live Wide Preview */}
              {cardCode.trim() && (
                <div className="flex flex-col items-center p-3 bg-white rounded-xl border w-full">
                  {codeType === 'barcode' ? (
                    <BarcodeSVG value={cardCode.trim()} height={80} />
                  ) : (
                    <QRCodeSVG value={cardCode.trim()} size={115} />
                  )}
                  <span className="text-[11px] text-gray-500 mt-1.5">
                    Live voorbeeld ({codeType === 'barcode' ? 'Streepjescode' : 'QR-code'})
                  </span>
                </div>
              )}

              {/* Card Color */}
              <div>
                <label className="block text-xs font-semibold text-gray-500 mb-1.5">
                  Kaartkleur
                </label>
                <div className="flex gap-2">
                  {CARD_COLORS.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setColor(c.id)}
                      className={`w-8 h-8 rounded-full bg-gradient-to-br ${c.bg} transition ${
                        color === c.id ? 'ring-2 ring-offset-2 ring-purple-500 scale-110' : 'opacity-75'
                      }`}
                      title={c.label}
                    />
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-500 mb-1">
                  Notitie (optioneel)
                </label>
                <input
                  type="text"
                  placeholder="bv. Op naam van..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full p-2.5 border dark:border-gray-700 rounded-xl dark:bg-gray-800 outline-none focus:ring-2 focus:ring-purple-500 text-sm"
                />
              </div>

              <button
                type="submit"
                disabled={isSaving || isScanningImage}
                className="w-full bg-purple-600 hover:bg-purple-700 text-white py-3 rounded-xl font-bold flex items-center justify-center gap-2 disabled:opacity-50 transition"
              >
                {isSaving ? <Loader2 className="animate-spin" size={18} /> : <Barcode size={18} />}
                Klantenkaart opslaan
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}