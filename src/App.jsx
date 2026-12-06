import { useState, useEffect, useMemo } from 'react';
import { pb } from './pocketbaseClient';
import FreezerTab from './FreezerTab';
import PantryTab from './PantryTab';
import LoyaltyCardsTab from './LoyaltyCardsTab';
import { GoogleGenerativeAI, SchemaType } from '@google/generative-ai';
import {
  Search, Plus, Clock, Users, ChefHat, X, Loader2, Trash2,
  Wand2, PenLine, ImagePlus, Edit2, Sun, Moon, Star, Check,
  Maximize2, ChevronLeft, ChevronRight, StickyNote, RotateCcw,
  Sparkles, Images, Save, Snowflake, Package, QrCode
} from 'lucide-react';
import imageCompression from 'browser-image-compression';


const genAI = new GoogleGenerativeAI(window.HA_CONFIG.GEMINI_API_KEY);

const DEFAULT_CATEGORIES = [
  'Main',
  'Salad',
  'Traybake',
  'Side',
  'Soup',
  'Italian',
  'Breakfast',
  'Dessert',
  'Snack',
  'Sauce / Dip',
  'Drink'
];

const emptyManualRecipe = {
  title: '',
  summary: '',
  category: '',
  rating: 0,
  made: false,
  notes: '',
  prep_time_minutes: 0,
  cook_time_minutes: 0,
  servings: 1,
  ingredients: [{ amount: '', unit: '', name: '' }],
  instructions: ['']
};

async function fileToGenerativePart(file) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onloadend = () =>
      resolve({
        inlineData: {
          data: reader.result.split(',')[1],
          mimeType: file.type
        }
      });
    reader.readAsDataURL(file);
  });
}

function extractRecipeImages(record) {
  const filenames = Array.isArray(record.image)
    ? record.image
    : record.image
      ? [record.image]
      : [];

  return filenames.map((filename) => ({
    filename,
    url: pb.files.getURL(record, filename)
  }));
}

function scaleAmount(amountStr, originalServings, targetServings) {
  if (!amountStr || !originalServings || originalServings <= 0 || originalServings === targetServings) {
    return amountStr;
  }

  const ratio = targetServings / originalServings;

  const parseSingleNumber = (token) => {
    const cleaned = token.trim().replace(',', '.');
    const mixedMatch = cleaned.match(/^(\d+)\s+(\d+)\/(\d+)$/);
    if (mixedMatch) {
      const whole = parseFloat(mixedMatch[1]);
      const num = parseFloat(mixedMatch[2]);
      const den = parseFloat(mixedMatch[3]);
      return den !== 0 ? whole + num / den : NaN;
    }
    const fracMatch = cleaned.match(/^(\d+)\/(\d+)$/);
    if (fracMatch) {
      const num = parseFloat(fracMatch[1]);
      const den = parseFloat(fracMatch[2]);
      return den !== 0 ? num / den : NaN;
    }
    if (/^\d+(\.\d+)?$/.test(cleaned)) {
      return parseFloat(cleaned);
    }
    return NaN;
  };

  const formatScaled = (val) => {
    if (isNaN(val)) return null;
    const rounded = Math.round(val * 100) / 100;
    return Number.isInteger(rounded) ? String(rounded) : String(rounded);
  };

  const rangeMatch = amountStr.trim().match(/^([\d\s.,/]+)\s*-\s*([\d\s.,/]+)$/);
  if (rangeMatch) {
    const low = parseSingleNumber(rangeMatch[1]);
    const high = parseSingleNumber(rangeMatch[2]);
    if (!isNaN(low) && !isNaN(high)) {
      return `${formatScaled(low * ratio)}-${formatScaled(high * ratio)}`;
    }
  }

  const parsed = parseSingleNumber(amountStr);
  if (!isNaN(parsed)) {
    return formatScaled(parsed * ratio);
  }

  return amountStr;
}

export default function App() {
  // Top-level Navigation Tab: 'recipes' | 'freezer' | 'pantry' | 'cards'
  const [activeAppTab, setActiveAppTab] = useState('recipes');

  // Collections State
  const [recipes, setRecipes] = useState([]);
  const [freezerItems, setFreezerItems] = useState([]);
  const [pantryItems, setPantryItems] = useState([]);
  const [loyaltyCards, setLoyaltyCards] = useState([]);
  const [freezerTriggerRecipe, setFreezerTriggerRecipe] = useState(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'made' | 'untried'
  const [minRating, setMinRating] = useState(0);
  const [isLoading, setIsLoading] = useState(true);

  // UI & Dark Mode States
  const [darkMode, setDarkMode] = useState(false);
  const [detailTab, setDetailTab] = useState('recipe'); // 'recipe' | 'manage'
  const [wakeLock, setWakeLock] = useState(null);

  // Modal & Viewer States
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [addMode, setAddMode] = useState('ai');
  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const [selectedRecipe, setSelectedRecipe] = useState(null);

  // Detail View Interactive States
  const [targetServings, setTargetServings] = useState(1);
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [lightboxIndex, setLightboxIndex] = useState(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [isSavingNote, setIsSavingNote] = useState(false);
  const [noteSavedFeedback, setNoteSavedFeedback] = useState(false);

  // AI States
  const [aiInputMode, setAiInputMode] = useState('text');
  const [pasteText, setPasteText] = useState('');
  const [importUrl, setImportUrl] = useState('');
  const [importImage, setImportImage] = useState(null);
  const [aiExtraContext, setAiExtraContext] = useState('');
  const [isParsing, setIsParsing] = useState(false);
  const [isSummarizingManual, setIsSummarizingManual] = useState(false);

  // Manual/Edit Entry States
  const [manualRecipe, setManualRecipe] = useState(emptyManualRecipe);
  const [existingImages, setExistingImages] = useState([]);
  const [deletedImageFilenames, setDeletedImageFilenames] = useState([]);
  const [newImageFiles, setNewImageFiles] = useState([]);
  const [isSavingManual, setIsSavingManual] = useState(false);
  const [isUploadingImage, setIsUploadingImage] = useState(false);

  // --- DARK MODE TOGGLE ---
  useEffect(() => {
    if (darkMode) {
      document.documentElement.classList.add('dark');
      document.body.classList.add('bg-gray-900', 'text-gray-100');
      document.body.classList.remove('bg-gray-50', 'text-gray-900');
    } else {
      document.documentElement.classList.remove('dark');
      document.body.classList.add('bg-gray-50', 'text-gray-900');
      document.body.classList.remove('bg-gray-900', 'text-gray-100');
    }
  }, [darkMode]);

  // --- KEEP SCREEN ON WAKE LOCK ---
  useEffect(() => {
    const requestWakeLock = async () => {
      if (isDetailModalOpen && 'wakeLock' in navigator) {
        try {
          const lock = await navigator.wakeLock.request('screen');
          setWakeLock(lock);
        } catch (err) {
          console.error('Wake Lock error:', err);
        }
      } else if (!isDetailModalOpen && wakeLock !== null) {
        wakeLock.release().then(() => setWakeLock(null));
      }
    };
    requestWakeLock();

    return () => {
      if (wakeLock !== null) wakeLock.release().then(() => setWakeLock(null));
    };
  }, [isDetailModalOpen]);

  // --- KEYBOARD NAVIGATION FOR LIGHTBOX & DETAIL MODAL ---
  useEffect(() => {
    if (lightboxIndex !== null && selectedRecipe) {
      const total = selectedRecipe.images?.length || 0;
      if (total === 0) return;

      const handleLightboxKey = (e) => {
        if (e.key === 'Escape') {
          setLightboxIndex(null);
        } else if (e.key === 'ArrowRight') {
          setLightboxIndex((prev) => (prev + 1) % total);
        } else if (e.key === 'ArrowLeft') {
          setLightboxIndex((prev) => (prev - 1 + total) % total);
        }
      };

      window.addEventListener('keydown', handleLightboxKey);
      return () => window.removeEventListener('keydown', handleLightboxKey);
    }

    if (isDetailModalOpen) {
      const handleModalEsc = (e) => {
        if (e.key === 'Escape') {
          closeDetailModal();
        }
      };
      window.addEventListener('keydown', handleModalEsc);
      return () => window.removeEventListener('keydown', handleModalEsc);
    }
  }, [lightboxIndex, selectedRecipe, isDetailModalOpen]);

  // --- AUTO LOGIN & FETCH ALL COLLECTIONS (POCKETBASE) ---
  useEffect(() => {
    async function authenticateAndFetch() {
      setIsLoading(true);
      try {
        const email = window.HA_CONFIG.AUTO_LOGIN_EMAIL;
        const password = window.HA_CONFIG.AUTO_LOGIN_PASSWORD;
        await pb.collection('_superusers').authWithPassword(email, password, { requestKey: null });
        await Promise.all([
          fetchRecipes(),
          fetchFreezerItems(),
          fetchPantryItems(),
          fetchLoyaltyCards()
        ]);
      } catch (error) {
        console.error('Auto-login failed:', error.message);
        alert('Login Failed. Check your PocketBase Superuser credentials in Home Assistant.');
      } finally {
        setIsLoading(false);
      }
    }
    authenticateAndFetch();
  }, []);

  function hydrateRecipe(record) {
    const images = extractRecipeImages(record);
    return {
      ...record,
      rating: Number(record.rating) || 0,
      made: Boolean(record.made),
      notes: record.notes || '',
      category: record.category || '',
      images,
      image_url: images[0]?.url || ''
    };
  }

  async function fetchRecipes() {
    try {
      const records = await pb.collection('recipes').getFullList({
        sort: '-created',
        requestKey: null
      });
      setRecipes(records.map(hydrateRecipe));
    } catch (error) {
      console.error('Fetch recipes error:', error);
    }
  }

  async function fetchFreezerItems() {
    try {
      const records = await pb.collection('freezer_items').getFullList({
        sort: '-created',
        requestKey: null
      });
      setFreezerItems(records);
    } catch (error) {
      console.error('Fetch freezer items error:', error);
    }
  }

  async function fetchPantryItems() {
    try {
      const records = await pb.collection('pantry_items').getFullList({
        sort: '-created',
        requestKey: null
      });
      setPantryItems(records);
    } catch (error) {
      console.error('Fetch pantry items error:', error);
    }
  }

  async function fetchLoyaltyCards() {
    try {
      const records = await pb.collection('loyalty_cards').getFullList({
        sort: '-created',
        requestKey: null
      });
      setLoyaltyCards(records);
    } catch (error) {
      console.error('Fetch loyalty cards error:', error);
    }
  }

  // --- UNIQUE INGREDIENTS (Autocomplete) ---
  const suggestedIngredients = useMemo(() => {
    const allIngredients = new Set();
    recipes.forEach((recipe) => {
      if (recipe.ingredients) {
        recipe.ingredients.forEach((ing) => {
          if (ing.name && ing.name.trim() !== '') allIngredients.add(ing.name.trim().toLowerCase());
        });
      }
    });
    return Array.from(allIngredients).sort();
  }, [recipes]);

  // --- PANTRY IN-STOCK LOOKUP (for subtle badge on recipe ingredients) ---
  const inStockPantryNames = useMemo(() => {
    return pantryItems
      .filter((i) => (i.status || 'in_stock') === 'in_stock' && i.name?.trim())
      .map((i) => i.name.trim().toLowerCase());
  }, [pantryItems]);

  function isIngredientInPantry(ingName) {
    if (!ingName) return false;
    const lower = ingName.trim().toLowerCase();
    return inStockPantryNames.some((p) => lower.includes(p) || p.includes(lower));
  }

  // --- AVAILABLE CATEGORIES ---
  const availableCategories = useMemo(() => {
    const categoryMap = new Map();
    DEFAULT_CATEGORIES.forEach((cat) => categoryMap.set(cat.toLowerCase(), cat));
    recipes.forEach((r) => {
      if (r.category && r.category.trim()) {
        const key = r.category.trim().toLowerCase();
        if (!categoryMap.has(key)) {
          categoryMap.set(key, r.category.trim());
        }
      }
    });
    return Array.from(categoryMap.values());
  }, [recipes]);

  // --- OPEN & CLOSE DETAIL MODAL ---
  function openRecipeDetail(recipe) {
    setSelectedRecipe(recipe);
    setTargetServings(recipe.servings || 1);
    setActiveImageIndex(0);
    setLightboxIndex(null);
    setNoteDraft(recipe.notes || '');
    setNoteSavedFeedback(false);
    setDetailTab('recipe');
    setIsDetailModalOpen(true);
  }

  function closeDetailModal() {
    setIsDetailModalOpen(false);
    setDetailTab('recipe');
    setLightboxIndex(null);
  }

  function handleSendRecipeToFreezer(recipe) {
    closeDetailModal();
    setFreezerTriggerRecipe(recipe);
    setActiveAppTab('freezer');
  }

  // --- QUICK UPDATES (RATING, MADE CHECKBOX, NOTES) ---
  async function handleQuickRating(recipeId, newRating, e) {
    if (e) e.stopPropagation();
    const target = recipes.find((r) => r.id === recipeId);
    if (!target) return;
    const finalRating = target.rating === newRating ? 0 : newRating;

    try {
      const updated = await pb.collection('recipes').update(recipeId, { rating: finalRating });
      const hydrated = hydrateRecipe(updated);
      setRecipes((prev) => prev.map((r) => (r.id === recipeId ? hydrated : r)));
      if (selectedRecipe?.id === recipeId) setSelectedRecipe(hydrated);
    } catch (error) {
      console.error('Failed to update rating:', error);
    }
  }

  async function handleQuickToggleMade(recipeId, e) {
    if (e) e.stopPropagation();
    const target = recipes.find((r) => r.id === recipeId);
    if (!target) return;
    const nextMade = !target.made;

    try {
      const updated = await pb.collection('recipes').update(recipeId, { made: nextMade });
      const hydrated = hydrateRecipe(updated);
      setRecipes((prev) => prev.map((r) => (r.id === recipeId ? hydrated : r)));
      if (selectedRecipe?.id === recipeId) setSelectedRecipe(hydrated);
    } catch (error) {
      console.error('Failed to update made status:', error);
    }
  }

  async function handleSaveNote() {
    if (!selectedRecipe) return;
    setIsSavingNote(true);
    setNoteSavedFeedback(false);
    try {
      const updated = await pb.collection('recipes').update(selectedRecipe.id, { notes: noteDraft });
      const hydrated = hydrateRecipe(updated);
      setRecipes((prev) => prev.map((r) => (r.id === selectedRecipe.id ? hydrated : r)));
      setSelectedRecipe(hydrated);
      setNoteSavedFeedback(true);
      setTimeout(() => setNoteSavedFeedback(false), 2500);
    } catch (error) {
      console.error('Failed to save note:', error);
      alert('Failed to save note: ' + error.message);
    } finally {
      setIsSavingNote(false);
    }
  }

  // --- MULTIPLE IMAGE SELECTION & COMPRESSION ---
  async function processSelectedImages(fileList) {
    const validFiles = Array.from(fileList || []).filter((f) => f && f.type.startsWith('image/'));
    if (validFiles.length === 0) return;

    setIsUploadingImage(true);
    try {
      const options = { maxSizeMB: 1, maxWidthOrHeight: 1400, useWebWorker: true };
      const compressedEntries = await Promise.all(
        validFiles.map(async (file) => {
          const compressed = await imageCompression(file, options);
          return {
            file: compressed,
            previewUrl: URL.createObjectURL(compressed)
          };
        })
      );
      setNewImageFiles((prev) => [...prev, ...compressedEntries]);
    } catch (error) {
      console.error('Image processing error:', error);
      alert('Failed to process image: ' + error.message);
    } finally {
      setIsUploadingImage(false);
    }
  }

  function handleImageUpload(e) {
    if (e.target.files?.length) {
      processSelectedImages(e.target.files);
      e.target.value = '';
    }
  }

  function handlePaste(e) {
    const items = e.clipboardData?.items;
    if (!items) return;
    const pastedFiles = [];
    for (const item of items) {
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) pastedFiles.push(file);
      }
    }
    if (pastedFiles.length > 0) {
      e.preventDefault();
      processSelectedImages(pastedFiles);
    }
  }

  function handleAIPaste(e) {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          setImportImage(file);
          break;
        }
      }
    }
  }

  function removeExistingImage(filename) {
    setExistingImages((prev) => prev.filter((img) => img.filename !== filename));
    setDeletedImageFilenames((prev) => [...prev, filename]);
  }

  function removeNewImage(index) {
    setNewImageFiles((prev) => prev.filter((_, idx) => idx !== index));
  }

  // --- AI PARSING ---
  async function parseRecipeWithAI() {
    setIsParsing(true);
    try {
      const model = genAI.getGenerativeModel({
        model: 'gemini-3.5-flash-lite',
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: SchemaType.OBJECT,
            properties: {
              title: { type: SchemaType.STRING },
              summary: {
                type: SchemaType.STRING,
                description:
                  'A concise, appetizing 1-2 sentence summary (max 160 characters). Infer from the dish if missing, or condense if the source description is too long.'
              },
              category: {
                type: SchemaType.STRING,
                description: `Best matching category from: ${DEFAULT_CATEGORIES.join(', ')}`
              },
              prep_time_minutes: { type: SchemaType.INTEGER },
              cook_time_minutes: { type: SchemaType.INTEGER },
              servings: { type: SchemaType.INTEGER },
              ingredients: {
                type: SchemaType.ARRAY,
                items: {
                  type: SchemaType.OBJECT,
                  properties: {
                    amount: { type: SchemaType.STRING },
                    unit: { type: SchemaType.STRING },
                    name: { type: SchemaType.STRING }
                  }
                }
              },
              instructions: { type: SchemaType.ARRAY, items: { type: SchemaType.STRING } }
            },
            required: ['title', 'summary', 'category', 'ingredients', 'instructions']
          }
        }
      });

      const extraContextInstruction = aiExtraContext.trim()
        ? `\n\nEXTRA USER TASK / CONTEXT (FOLLOW CAREFULLY):\n${aiExtraContext.trim()}\nApply this extra instruction directly to the extracted recipe (for example: adapting ingredients, converting units, scaling servings, translating, or setting a specific category).`
        : '';

      const basePrompt = `Extract the recipe details into JSON. Extract exact times, servings, ingredients, and instructions.
For "summary": always provide a clear, appetizing 1-2 sentence summary (under 160 characters). If the source has no summary, infer one from the ingredients and cooking method; if the source summary is too long or wordy, condense it.
For "category": classify into the closest match from [${DEFAULT_CATEGORIES.join(', ')}].${extraContextInstruction}`;

      let promptArgs = [];

      if (aiInputMode === 'text') {
        if (!pasteText.trim()) throw new Error('Please enter recipe text.');
        promptArgs = [`${basePrompt}\n\nText:\n${pasteText}`];
      } else if (aiInputMode === 'url') {
        if (!importUrl.trim()) throw new Error('Please enter a URL.');
        const response = await fetch(`https://corsproxy.io/?${encodeURIComponent(importUrl)}`);
        if (!response.ok) throw new Error('Failed to fetch the website URL.');
        const html = await response.text();
        promptArgs = [`${basePrompt}\n\nFind the main recipe hidden in this HTML code:\n\n${html}`];
      } else if (aiInputMode === 'image') {
        if (!importImage) throw new Error('Please upload an image.');
        const imagePart = await fileToGenerativePart(importImage);
        promptArgs = [`${basePrompt}\n\nRead the recipe from this uploaded image.`, imagePart];
      }

      let result;
      let retries = 3;
      while (retries > 0) {
        try {
          result = await model.generateContent(promptArgs);
          break;
        } catch (e) {
          if (e.message.includes('503') && retries > 1) {
            await new Promise((resolve) => setTimeout(resolve, 2000));
            retries--;
          } else {
            throw e;
          }
        }
      }

      const rawText = result.response.text().replace(/```json/gi, '').replace(/```/g, '').trim();
      const parsedData = JSON.parse(rawText);

      const record = await pb.collection('recipes').create({
        ...parsedData,
        rating: 0,
        made: false,
        notes: ''
      });
      setRecipes((prev) => [hydrateRecipe(record), ...prev]);
      closeAddModal();
    } catch (error) {
      console.error(error);
      alert(`Parsing failed: ${error.message}`);
    } finally {
      setIsParsing(false);
    }
  }

  // --- AI SUMMARY GENERATOR ---
  async function generateSummaryForManualRecipe() {
    if (!manualRecipe.title && manualRecipe.ingredients.every((i) => !i.name.trim())) {
      return alert('Add a title or a few ingredients first so Gemini can infer a summary.');
    }
    setIsSummarizingManual(true);
    try {
      const model = genAI.getGenerativeModel({ model: 'gemini-3.5-flash-lite' });
      const prompt = `Write a concise, appetizing 1–2 sentence summary (maximum 160 characters, plain text only, no quotes) for this recipe. If an existing summary is provided below, condense and improve it.

Title: ${manualRecipe.title}
Category: ${manualRecipe.category || 'Unspecified'}
Existing Summary: ${manualRecipe.summary || 'None'}
Ingredients: ${manualRecipe.ingredients.map((i) => `${i.amount} ${i.unit} ${i.name}`.trim()).filter(Boolean).join(', ')}
Instructions: ${manualRecipe.instructions.filter(Boolean).join(' ')}`;

      const result = await model.generateContent(prompt);
      const generated = result.response.text().trim();
      setManualRecipe((prev) => ({ ...prev, summary: generated }));
    } catch (error) {
      console.error('Summary generation error:', error);
      alert('Failed to generate summary: ' + error.message);
    } finally {
      setIsSummarizingManual(false);
    }
  }

  // --- SAVE & EDIT LOGIC ---
  async function saveManualRecipe() {
    if (!manualRecipe.title) return alert('Title is required!');
    setIsSavingManual(true);

    try {
      const formData = new FormData();
      formData.append('title', manualRecipe.title);
      formData.append('summary', manualRecipe.summary || '');
      formData.append('category', manualRecipe.category || '');
      formData.append('rating', manualRecipe.rating || 0);
      formData.append('made', manualRecipe.made ? 'true' : 'false');
      formData.append('notes', manualRecipe.notes || '');
      formData.append('prep_time_minutes', manualRecipe.prep_time_minutes || 0);
      formData.append('cook_time_minutes', manualRecipe.cook_time_minutes || 0);
      formData.append('servings', manualRecipe.servings || 1);

      const cleanedIngredients = manualRecipe.ingredients.filter((i) => i.name.trim() !== '');
      const cleanedInstructions = manualRecipe.instructions.filter((i) => i.trim() !== '');
      formData.append('ingredients', JSON.stringify(cleanedIngredients));
      formData.append('instructions', JSON.stringify(cleanedInstructions));

      deletedImageFilenames.forEach((filename) => {
        formData.append('image-', filename);
      });

      newImageFiles.forEach((item) => {
        formData.append('image', item.file);
      });

      let savedRecord;
      if (manualRecipe.id) {
        savedRecord = await pb.collection('recipes').update(manualRecipe.id, formData);
        const hydrated = hydrateRecipe(savedRecord);
        setRecipes((prev) => prev.map((r) => (r.id === hydrated.id ? hydrated : r)));
        closeAddModal();
        openRecipeDetail(hydrated);
      } else {
        savedRecord = await pb.collection('recipes').create(formData);
        const hydrated = hydrateRecipe(savedRecord);
        setRecipes((prev) => [hydrated, ...prev]);
        closeAddModal();
      }
    } catch (error) {
      console.error('Save error:', error);
      alert('Failed to save recipe: ' + error.message);
    } finally {
      setIsSavingManual(false);
    }
  }

  function startEditing(recipe) {
    closeDetailModal();
    setManualRecipe({
      ...emptyManualRecipe,
      ...recipe,
      ingredients:
        recipe.ingredients && recipe.ingredients.length > 0
          ? recipe.ingredients.map((i) => ({ ...i }))
          : [{ amount: '', unit: '', name: '' }],
      instructions:
        recipe.instructions && recipe.instructions.length > 0 ? [...recipe.instructions] : ['']
    });
    setExistingImages(recipe.images || []);
    setDeletedImageFilenames([]);
    setNewImageFiles([]);
    setAddMode('manual');
    setIsAddModalOpen(true);
  }

  function openNewRecipeModal() {
    setManualRecipe(emptyManualRecipe);
    setExistingImages([]);
    setDeletedImageFilenames([]);
    setNewImageFiles([]);
    setAiExtraContext('');
    setPasteText('');
    setImportUrl('');
    setImportImage(null);
    setAddMode('ai');
    setIsAddModalOpen(true);
  }

  function closeAddModal() {
    setIsAddModalOpen(false);
    setPasteText('');
    setImportUrl('');
    setImportImage(null);
    setAiExtraContext('');
    setManualRecipe(emptyManualRecipe);
    setExistingImages([]);
    setDeletedImageFilenames([]);
    setNewImageFiles([]);
    setAddMode('ai');
  }

  async function deleteRecipe(id) {
    if (!confirm('Are you sure you want to permanently delete this recipe?')) return;
    try {
      await pb.collection('recipes').delete(id);
      setRecipes((prev) => prev.filter((r) => r.id !== id));
      closeDetailModal();
    } catch (error) {
      alert('Failed to delete recipe.');
    }
  }

  // --- FILTERING & INGREDIENT SEARCH ---
  const searchTerms = useMemo(() => {
    const raw = searchQuery.trim().toLowerCase();
    return raw ? raw.split(',').map((t) => t.trim()).filter(Boolean) : [];
  }, [searchQuery]);

  const filteredRecipes = useMemo(() => {
    return recipes.filter((r) => {
      if (selectedCategory !== 'All') {
        if ((r.category || '').trim().toLowerCase() !== selectedCategory.toLowerCase()) {
          return false;
        }
      }

      if (statusFilter === 'made' && !r.made) return false;
      if (statusFilter === 'untried' && r.made) return false;

      if (minRating > 0 && (r.rating || 0) < minRating) return false;

      if (searchTerms.length > 0) {
        const title = (r.title || '').toLowerCase();
        const summary = (r.summary || '').toLowerCase();
        const category = (r.category || '').toLowerCase();
        const notes = (r.notes || '').toLowerCase();
        const tags = (r.tags || []).map((t) => t.toLowerCase());
        const ingredientNames = (r.ingredients || []).map((i) => (i.name || '').toLowerCase());

        const allTermsMatch = searchTerms.every(
          (term) =>
            title.includes(term) ||
            summary.includes(term) ||
            category.includes(term) ||
            notes.includes(term) ||
            tags.some((tag) => tag.includes(term)) ||
            ingredientNames.some((ing) => ing.includes(term))
        );

        if (!allTermsMatch) return false;
      }

      return true;
    });
  }, [recipes, selectedCategory, statusFilter, minRating, searchTerms]);

  const activeDetailImages = selectedRecipe?.images || [];
  const safeActiveImageIndex =
    activeDetailImages.length > 0 ? Math.min(activeImageIndex, activeDetailImages.length - 1) : 0;

  const totalFreezerServings = useMemo(
    () => freezerItems.reduce((sum, item) => sum + (Number(item.servings) || 1), 0),
    [freezerItems]
  );

  return (
    <div className="min-h-screen w-full transition-colors duration-200">
      <div className="max-w-6xl mx-auto p-6">
        {/* HEADER */}
        <header className="flex flex-col md:flex-row justify-between items-center mb-5 gap-4">
          <div className="flex items-center justify-between w-full md:w-auto">
            <div
              onClick={() => setActiveAppTab('recipes')}
              className="flex items-center gap-3 text-emerald-600 dark:text-emerald-400 cursor-pointer"
            >
              <ChefHat size={32} />
              <h1 className="text-3xl font-bold">Main Menu ;)</h1>
            </div>

            {/* Mobile Dark Mode Toggle */}
            <button
              onClick={() => setDarkMode(!darkMode)}
              className="flex md:hidden p-2 border rounded-xl hover:bg-gray-100 dark:border-gray-700 dark:hover:bg-gray-800 transition-colors"
              title="Toggle Dark Mode"
            >
              {darkMode ? <Sun size={20} className="text-yellow-400" /> : <Moon size={20} className="text-gray-500" />}
            </button>
          </div>

          <div className="flex w-full md:w-auto gap-3 items-center justify-end">
            {activeAppTab === 'recipes' && (
              <>
                <div className="relative flex-1 md:w-96">
                  <Search className="absolute left-3 top-3 text-gray-400" size={20} />
                  <input
                    type="text"
                    placeholder="Search title or ingredients (e.g. chicken, garlic)..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full pl-10 pr-8 py-2 border rounded-xl focus:ring-2 focus:ring-emerald-500 outline-none dark:bg-gray-800 dark:border-gray-700 dark:text-white transition-colors"
                  />
                  {searchQuery && (
                    <button
                      onClick={() => setSearchQuery('')}
                      className="absolute right-2.5 top-2.5 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
                      title="Clear search"
                    >
                      <X size={18} />
                    </button>
                  )}
                </div>

                <button
                  onClick={openNewRecipeModal}
                  className="bg-emerald-600 text-white px-4 py-2 rounded-xl flex items-center gap-2 hover:bg-emerald-700 transition font-medium"
                >
                  <Plus size={20} /> <span className="hidden md:inline">Add</span>
                </button>
              </>
            )}

            {/* Desktop Dark Mode Toggle */}
            <button
              onClick={() => setDarkMode(!darkMode)}
              className="hidden md:flex p-2 border rounded-xl hover:bg-gray-100 dark:border-gray-700 dark:hover:bg-gray-800 transition-colors"
              title="Toggle Dark Mode"
            >
              {darkMode ? <Sun size={20} className="text-yellow-400" /> : <Moon size={20} className="text-gray-500" />}
            </button>
          </div>
        </header>

        {/* TOP NAVIGATION TABS */}
        <nav className="flex items-center gap-2 overflow-x-auto pb-2 mb-6 border-b dark:border-gray-800 no-scrollbar">
          <button
            onClick={() => setActiveAppTab('recipes')}
            className={`px-4 py-2.5 rounded-xl font-bold text-sm flex items-center gap-2 whitespace-nowrap transition ${
              activeAppTab === 'recipes'
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 border dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-700'
            }`}
          >
            <ChefHat size={18} />
            <span>Recepten</span>
            <span
              className={`text-xs px-2 py-0.5 rounded-full ${
                activeAppTab === 'recipes'
                  ? 'bg-white/20 text-white'
                  : 'bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300'
              }`}
            >
              {recipes.length}
            </span>
          </button>

          <button
            onClick={() => setActiveAppTab('freezer')}
            className={`px-4 py-2.5 rounded-xl font-bold text-sm flex items-center gap-2 whitespace-nowrap transition ${
              activeAppTab === 'freezer'
                ? 'bg-sky-600 text-white shadow-sm'
                : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 border dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-700'
            }`}
          >
            <Snowflake size={18} />
            <span>In diepvries</span>
            {totalFreezerServings > 0 && (
              <span
                className={`text-xs px-2 py-0.5 rounded-full ${
                  activeAppTab === 'freezer'
                    ? 'bg-white/20 text-white'
                    : 'bg-sky-100 dark:bg-sky-900/50 text-sky-700 dark:text-sky-300'
                }`}
              >
                {totalFreezerServings}p
              </span>
            )}
          </button>

          <button
            onClick={() => setActiveAppTab('pantry')}
            className={`px-4 py-2.5 rounded-xl font-bold text-sm flex items-center gap-2 whitespace-nowrap transition ${
              activeAppTab === 'pantry'
                ? 'bg-amber-600 text-white shadow-sm'
                : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 border dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-700'
            }`}
          >
            <Package size={18} />
            <span>Keukenkast</span>
            {pantryItems.length > 0 && (
              <span
                className={`text-xs px-2 py-0.5 rounded-full ${
                  activeAppTab === 'pantry'
                    ? 'bg-white/20 text-white'
                    : 'bg-amber-100 dark:bg-amber-900/50 text-amber-700 dark:text-amber-300'
                }`}
              >
                {pantryItems.length}
              </span>
            )}
          </button>

          <button
            onClick={() => setActiveAppTab('cards')}
            className={`px-4 py-2.5 rounded-xl font-bold text-sm flex items-center gap-2 whitespace-nowrap transition ${
              activeAppTab === 'cards'
                ? 'bg-purple-600 text-white shadow-sm'
                : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 border dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-700'
            }`}
          >
            <QrCode size={18} />
            <span>Klantenkaarten</span>
            {loyaltyCards.length > 0 && (
              <span
                className={`text-xs px-2 py-0.5 rounded-full ${
                  activeAppTab === 'cards'
                    ? 'bg-white/20 text-white'
                    : 'bg-purple-100 dark:bg-purple-900/50 text-purple-700 dark:text-purple-300'
                }`}
              >
                {loyaltyCards.length}
              </span>
            )}
          </button>
        </nav>

        {/* TAB 2: IN DIEPVRIES */}
        {activeAppTab === 'freezer' && (
          <FreezerTab
            recipes={recipes}
            freezerItems={freezerItems}
            setFreezerItems={setFreezerItems}
            onOpenRecipe={(recipe) => openRecipeDetail(recipe)}
            externalTriggerRecipe={freezerTriggerRecipe}
            onClearExternalTrigger={() => setFreezerTriggerRecipe(null)}
          />
        )}

        {/* TAB 3: KEUKENKAST */}
        {activeAppTab === 'pantry' && (
          <PantryTab pantryItems={pantryItems} setPantryItems={setPantryItems} />
        )}

        {/* TAB 4: KLANTENKAARTEN */}
        {activeAppTab === 'cards' && (
          <LoyaltyCardsTab loyaltyCards={loyaltyCards} setLoyaltyCards={setLoyaltyCards} />
        )}

        {/* TAB 1: RECEPTEN */}
        {activeAppTab === 'recipes' && (
          <>
            {/* FILTER & CATEGORY BAR */}
            <div className="mb-6 space-y-3">
              {/* Categories */}
              <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
                {['All', ...availableCategories].map((cat) => (
                  <button
                    key={cat}
                    onClick={() => setSelectedCategory(cat)}
                    className={`px-3.5 py-1.5 rounded-full text-sm font-medium whitespace-nowrap transition ${
                      selectedCategory === cat
                        ? 'bg-emerald-600 text-white shadow-sm'
                        : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 border dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-700'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              {/* Made Status & Minimum Rating Filters */}
              <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
                <div className="flex items-center gap-2">
                  {[
                    { id: 'all', label: 'All Recipes' },
                    { id: 'made', label: '✓ Already Made' },
                    { id: 'untried', label: 'To Try' }
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      onClick={() => setStatusFilter(tab.id)}
                      className={`px-3 py-1 rounded-lg font-medium transition ${
                        statusFilter === tab.id
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300'
                          : 'text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1.5">
                  <span className="text-gray-500 dark:text-gray-400 text-xs mr-1">Min rating:</span>
                  {[0, 3, 4, 5].map((starVal) => (
                    <button
                      key={starVal}
                      onClick={() => setMinRating(starVal)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-medium flex items-center gap-1 transition ${
                        minRating === starVal
                          ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                          : 'text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800'
                      }`}
                    >
                      {starVal === 0 ? (
                        'Any'
                      ) : (
                        <>
                          {starVal}+ <Star size={12} className="fill-amber-400 text-amber-400" />
                        </>
                      )}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* RECIPE GRID */}
            {isLoading ? (
              <div className="flex justify-center mt-20">
                <Loader2 className="animate-spin text-emerald-600" size={40} />
              </div>
            ) : filteredRecipes.length === 0 ? (
              <div className="text-center py-16 text-gray-500 dark:text-gray-400">
                <ChefHat size={48} className="mx-auto mb-3 opacity-40" />
                <p className="text-lg font-medium">No matching recipes found.</p>
                <p className="text-sm mt-1">
                  Try clearing your filters or searching by different ingredients.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {filteredRecipes.map((recipe) => {
                  const matchedIngredients =
                    searchTerms.length > 0
                      ? (recipe.ingredients || [])
                          .map((i) => i.name?.trim())
                          .filter(
                            (name) =>
                              name && searchTerms.some((term) => name.toLowerCase().includes(term))
                          )
                      : [];

                  return (
                    <div
                      key={recipe.id}
                      onClick={() => openRecipeDetail(recipe)}
                      className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm hover:shadow-md transition cursor-pointer border dark:border-gray-700 overflow-hidden group flex flex-col"
                    >
                      {/* Card Image */}
                      <div className="h-48 bg-emerald-100 dark:bg-emerald-900/30 flex items-center justify-center overflow-hidden relative">
                        {recipe.image_url ? (
                          <img
                            src={recipe.image_url}
                            alt={recipe.title}
                            loading="lazy"
                            decoding="async"
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          />
                        ) : (
                          <ChefHat size={48} className="text-emerald-300 dark:text-emerald-700" />
                        )}

                        {recipe.category && (
                          <span className="absolute top-3 left-3 bg-black/60 backdrop-blur-sm text-white text-xs font-semibold px-2.5 py-1 rounded-full">
                            {recipe.category}
                          </span>
                        )}

                        <button
                          type="button"
                          onClick={(e) => handleQuickToggleMade(recipe.id, e)}
                          title={recipe.made ? 'Marked as made (click to unmark)' : 'Mark as already made'}
                          className={`absolute top-3 right-3 px-2.5 py-1 rounded-full text-xs font-bold flex items-center gap-1 backdrop-blur-sm transition shadow-sm ${
                            recipe.made
                              ? 'bg-emerald-600 text-white'
                              : 'bg-white/85 dark:bg-gray-900/80 text-gray-700 dark:text-gray-200 hover:bg-white'
                          }`}
                        >
                          <span
                            className={`w-3.5 h-3.5 rounded flex items-center justify-center border ${
                              recipe.made
                                ? 'border-white bg-white/20'
                                : 'border-gray-400 dark:border-gray-500'
                            }`}
                          >
                            {recipe.made && <Check size={11} strokeWidth={3} />}
                          </span>
                          Made
                        </button>

                        {recipe.images?.length > 1 && (
                          <span className="absolute bottom-2.5 right-2.5 bg-black/65 backdrop-blur-sm text-white text-xs font-medium px-2 py-0.5 rounded-md flex items-center gap-1">
                            <Images size={13} /> {recipe.images.length}
                          </span>
                        )}
                      </div>

                      {/* Card Body */}
                      <div className="p-5 flex-1 flex flex-col justify-between">
                        <div>
                          <div className="flex items-start justify-between gap-2 mb-1.5">
                            <h3 className="font-bold text-xl line-clamp-1 dark:text-white">
                              {recipe.title}
                            </h3>
                          </div>

                          {/* Star Rating Row */}
                          <div
                            className="flex items-center gap-0.5 mb-2.5"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {[1, 2, 3, 4, 5].map((star) => (
                              <button
                                key={star}
                                type="button"
                                onClick={(e) => handleQuickRating(recipe.id, star, e)}
                                className="p-0.5 hover:scale-110 transition-transform"
                                title={`Rate ${star} star${star > 1 ? 's' : ''}`}
                              >
                                <Star
                                  size={15}
                                  className={
                                    star <= (recipe.rating || 0)
                                      ? 'fill-amber-400 text-amber-400'
                                      : 'text-gray-300 dark:text-gray-600'
                                  }
                                />
                              </button>
                            ))}
                            {recipe.notes?.trim() && (
                              <span
                                className="ml-auto text-xs text-emerald-600 dark:text-emerald-400 flex items-center gap-1"
                                title="Has personal notes"
                              >
                                <StickyNote size={13} /> Notes
                              </span>
                            )}
                          </div>

                          <p className="text-gray-500 dark:text-gray-400 text-sm mb-3 line-clamp-2">
                            {recipe.summary || 'No summary available.'}
                          </p>

                          {matchedIngredients.length > 0 && (
                            <div className="mb-3 flex flex-wrap gap-1">
                              {matchedIngredients.slice(0, 3).map((ingName, idx) => (
                                <span
                                  key={idx}
                                  className="text-xs bg-emerald-50 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 px-2 py-0.5 rounded-md font-medium"
                                >
                                  ✓ {ingName}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>

                        <div className="flex gap-4 text-sm text-gray-600 dark:text-gray-400 pt-2 border-t dark:border-gray-700/60">
                          <span className="flex items-center gap-1">
                            <Clock size={16} />{' '}
                            {(recipe.prep_time_minutes || 0) + (recipe.cook_time_minutes || 0)}m
                          </span>
                          <span className="flex items-center gap-1">
                            <Users size={16} /> {recipe.servings || 1}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}

        {/* ADD / EDIT RECIPE MODAL */}
        {isAddModalOpen && (
          <div
            onClick={closeAddModal}
            className="fixed inset-0 bg-black/70 flex items-center justify-center p-4 z-[100] overflow-y-auto"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="bg-white dark:bg-gray-900 dark:text-white rounded-2xl p-6 w-full max-w-3xl my-8 border dark:border-gray-800 shadow-2xl"
            >
              <div className="flex justify-between items-center mb-6">
                <h2 className="text-2xl font-bold">{manualRecipe.id ? 'Edit Recipe' : 'Add Recipe'}</h2>
                <button
                  onClick={closeAddModal}
                  className="p-2 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-full transition"
                >
                  <X className="text-gray-500" />
                </button>
              </div>

              {!manualRecipe.id && (
                <div className="flex gap-2 mb-6 bg-gray-100 dark:bg-gray-800 p-1 rounded-xl">
                  <button
                    onClick={() => setAddMode('ai')}
                    className={`flex-1 py-2 rounded-lg font-medium flex items-center justify-center gap-2 transition ${
                      addMode === 'ai'
                        ? 'bg-white dark:bg-gray-700 shadow-sm text-emerald-600 dark:text-emerald-400'
                        : 'text-gray-500'
                    }`}
                  >
                    <Wand2 size={18} /> Auto AI
                  </button>
                  <button
                    onClick={() => setAddMode('manual')}
                    className={`flex-1 py-2 rounded-lg font-medium flex items-center justify-center gap-2 transition ${
                      addMode === 'manual'
                        ? 'bg-white dark:bg-gray-700 shadow-sm text-emerald-600 dark:text-emerald-400'
                        : 'text-gray-500'
                    }`}
                  >
                    <PenLine size={18} /> Manual
                  </button>
                </div>
              )}

              {/* AI IMPORT MODE */}
              {addMode === 'ai' && !manualRecipe.id && (
                <div className="animate-in fade-in duration-200 space-y-4">
                  <div className="flex gap-2 text-sm mb-2">
                    <button
                      onClick={() => setAiInputMode('text')}
                      className={`px-4 py-1 rounded-full ${
                        aiInputMode === 'text'
                          ? 'bg-emerald-100 text-emerald-700 font-bold dark:bg-emerald-900/40 dark:text-emerald-400'
                          : 'text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800'
                      }`}
                    >
                      Paste Text
                    </button>
                    <button
                      onClick={() => setAiInputMode('url')}
                      className={`px-4 py-1 rounded-full ${
                        aiInputMode === 'url'
                          ? 'bg-emerald-100 text-emerald-700 font-bold dark:bg-emerald-900/40 dark:text-emerald-400'
                          : 'text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800'
                      }`}
                    >
                      From URL
                    </button>
                    <button
                      onClick={() => setAiInputMode('image')}
                      className={`px-4 py-1 rounded-full ${
                        aiInputMode === 'image'
                          ? 'bg-emerald-100 text-emerald-700 font-bold dark:bg-emerald-900/40 dark:text-emerald-400'
                          : 'text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800'
                      }`}
                    >
                      Upload Screenshot
                    </button>
                  </div>

                  {aiInputMode === 'text' && (
                    <textarea
                      value={pasteText}
                      onChange={(e) => setPasteText(e.target.value)}
                      placeholder="Paste recipe text..."
                      className="w-full h-40 border dark:border-gray-700 rounded-xl p-4 focus:ring-2 focus:ring-emerald-500 outline-none resize-none dark:bg-gray-800"
                    />
                  )}

                  {aiInputMode === 'url' && (
                    <input
                      type="url"
                      value={importUrl}
                      onChange={(e) => setImportUrl(e.target.value)}
                      placeholder="https://www.recipeblog.com/..."
                      className="w-full p-4 border dark:border-gray-700 rounded-xl focus:ring-2 focus:ring-emerald-500 outline-none dark:bg-gray-800"
                    />
                  )}

                  {aiInputMode === 'image' && (
                    <div
                      tabIndex={0}
                      onPaste={handleAIPaste}
                      className="border-2 border-dashed border-gray-300 dark:border-gray-700 rounded-xl p-6 flex flex-col items-center justify-center bg-gray-50 dark:bg-gray-800 focus:border-emerald-500 focus:outline-none cursor-pointer min-h-[150px]"
                    >
                      {importImage ? (
                        <div className="text-center">
                          <p className="text-emerald-600 dark:text-emerald-400 font-bold mb-2">
                            Selected: {importImage.name}
                          </p>
                          <button
                            onClick={() => setImportImage(null)}
                            className="text-red-500 text-sm hover:underline font-bold"
                          >
                            Remove Image
                          </button>
                        </div>
                      ) : (
                        <div className="text-center">
                          <label className="cursor-pointer text-emerald-600 dark:text-emerald-400 font-bold hover:underline">
                            Click to select or press Ctrl+V to paste
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={(e) => setImportImage(e.target.files[0])}
                            />
                          </label>
                          <p className="text-gray-400 text-sm mt-2">
                            Paste a screenshot of a recipe page or cookbook
                          </p>
                        </div>
                      )}
                    </div>
                  )}

                  <div className="bg-gray-50 dark:bg-gray-800/70 p-3.5 rounded-xl border dark:border-gray-700 space-y-2">
                    <label className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400 flex items-center gap-1.5">
                      <Sparkles size={14} className="text-emerald-500" /> Extra instructions or
                      context for Gemini (optional)
                    </label>
                    <textarea
                      value={aiExtraContext}
                      onChange={(e) => setAiExtraContext(e.target.value)}
                      placeholder='e.g. "Convert cups/oz to grams/ml", "Make it vegetarian", "Translate to English", or "Scale for 4 people"...'
                      rows="2"
                      className="w-full p-2.5 text-sm border dark:border-gray-700 rounded-lg focus:ring-2 focus:ring-emerald-500 outline-none resize-none bg-white dark:bg-gray-900"
                    />
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        'Convert units to metric (g/ml/°C)',
                        'Translate to English',
                        'Make vegetarian',
                        'Scale to 4 servings'
                      ].map((chip) => (
                        <button
                          key={chip}
                          type="button"
                          onClick={() =>
                            setAiExtraContext((prev) =>
                              prev.trim() ? `${prev.trim()}; ${chip}` : chip
                            )
                          }
                          className="text-xs px-2.5 py-1 rounded-full bg-white dark:bg-gray-800 border dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:border-emerald-500 transition"
                        >
                          + {chip}
                        </button>
                      ))}
                    </div>
                  </div>

                  <button
                    onClick={parseRecipeWithAI}
                    disabled={isParsing}
                    className="w-full bg-emerald-600 text-white py-3 rounded-xl font-bold hover:bg-emerald-700 disabled:opacity-50 flex justify-center items-center gap-2"
                  >
                    {isParsing ? (
                      <>
                        <Loader2 className="animate-spin" size={20} /> Extracting with Gemini...
                      </>
                    ) : (
                      'Extract & Save with AI'
                    )}
                  </button>
                </div>
              )}

              {/* MANUAL / EDIT MODE */}
              {addMode === 'manual' && (
                <div className="space-y-6 animate-in fade-in duration-200 h-[65vh] overflow-y-auto pr-2 no-scrollbar">
                  <div
                    tabIndex={0}
                    onPaste={handlePaste}
                    className="border-2 border-dashed border-gray-200 dark:border-gray-700 rounded-xl p-4 flex flex-col items-center justify-center gap-3 relative bg-gray-50 dark:bg-gray-800 focus:border-emerald-500 focus:outline-none"
                  >
                    {(existingImages.length > 0 || newImageFiles.length > 0) && (
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 w-full mb-2">
                        {existingImages.map((img, idx) => (
                          <div
                            key={img.filename}
                            className="relative h-28 rounded-lg overflow-hidden group border dark:border-gray-700"
                          >
                            <img src={img.url} alt="" className="w-full h-full object-cover" />
                            {idx === 0 && (
                              <span className="absolute bottom-1.5 left-1.5 bg-emerald-600 text-white text-[10px] font-bold px-2 py-0.5 rounded">
                                Cover
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => removeExistingImage(img.filename)}
                              className="absolute top-1.5 right-1.5 bg-red-600 text-white p-1 rounded-full opacity-90 hover:opacity-100 shadow"
                              title="Remove photo"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        ))}

                        {newImageFiles.map((item, idx) => (
                          <div
                            key={idx}
                            className="relative h-28 rounded-lg overflow-hidden group border border-emerald-400"
                          >
                            <img src={item.previewUrl} alt="" className="w-full h-full object-cover" />
                            {existingImages.length === 0 && idx === 0 && (
                              <span className="absolute bottom-1.5 left-1.5 bg-emerald-600 text-white text-[10px] font-bold px-2 py-0.5 rounded">
                                Cover
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => removeNewImage(idx)}
                              className="absolute top-1.5 right-1.5 bg-red-600 text-white p-1 rounded-full opacity-90 hover:opacity-100 shadow"
                              title="Remove photo"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="flex flex-col items-center py-2">
                      <ImagePlus size={32} className="text-gray-400 mb-1" />
                      <label className="cursor-pointer text-emerald-600 dark:text-emerald-400 font-bold hover:underline text-sm">
                        Click to add photos (multiple allowed) or press Ctrl+V
                        <input
                          type="file"
                          accept="image/*"
                          multiple
                          className="hidden"
                          onChange={handleImageUpload}
                          disabled={isUploadingImage}
                        />
                      </label>
                      <p className="text-gray-400 text-xs mt-0.5">
                        First photo is used as the recipe card cover
                      </p>
                    </div>

                    {isUploadingImage && (
                      <div className="absolute inset-0 bg-white/80 dark:bg-gray-900/80 flex items-center justify-center flex-col gap-2 rounded-xl">
                        <Loader2 className="animate-spin text-emerald-600" size={32} />
                        <span className="font-bold">Compressing photos...</span>
                      </div>
                    )}
                  </div>

                  <div className="space-y-4">
                    <input
                      type="text"
                      placeholder="Recipe Title *"
                      value={manualRecipe.title}
                      onChange={(e) => setManualRecipe({ ...manualRecipe, title: e.target.value })}
                      className="w-full p-3 border dark:border-gray-700 rounded-xl font-bold text-lg focus:ring-2 focus:ring-emerald-500 outline-none dark:bg-gray-800"
                    />

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs text-gray-500 mb-1">Category</label>
                        <input
                          type="text"
                          list="category-suggestions"
                          placeholder="e.g. Salad, Traybake, Side..."
                          value={manualRecipe.category || ''}
                          onChange={(e) =>
                            setManualRecipe({ ...manualRecipe, category: e.target.value })
                          }
                          className="w-full p-2.5 border dark:border-gray-700 rounded-xl outline-none focus:ring-2 focus:ring-emerald-500 dark:bg-gray-800 text-sm"
                        />
                        <datalist id="category-suggestions">
                          {availableCategories.map((cat) => (
                            <option key={cat} value={cat} />
                          ))}
                        </datalist>
                      </div>

                      <div>
                        <label className="block text-xs text-gray-500 mb-1">Rating</label>
                        <div className="flex items-center gap-1 p-2 border dark:border-gray-700 rounded-xl dark:bg-gray-800 h-[42px]">
                          {[1, 2, 3, 4, 5].map((star) => (
                            <button
                              key={star}
                              type="button"
                              onClick={() =>
                                setManualRecipe({
                                  ...manualRecipe,
                                  rating: manualRecipe.rating === star ? 0 : star
                                })
                              }
                              className="p-0.5 hover:scale-110 transition-transform"
                            >
                              <Star
                                size={18}
                                className={
                                  star <= (manualRecipe.rating || 0)
                                    ? 'fill-amber-400 text-amber-400'
                                    : 'text-gray-300 dark:text-gray-600'
                                }
                              />
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs text-gray-500 mb-1">Status</label>
                        <label className="flex items-center gap-2.5 p-2.5 border dark:border-gray-700 rounded-xl dark:bg-gray-800 cursor-pointer h-[42px]">
                          <input
                            type="checkbox"
                            checked={Boolean(manualRecipe.made)}
                            onChange={(e) =>
                              setManualRecipe({ ...manualRecipe, made: e.target.checked })
                            }
                            className="w-4 h-4 text-emerald-600 rounded"
                          />
                          <span className="text-sm font-medium">Already made</span>
                        </label>
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-xs text-gray-500">Short Summary</label>
                        <button
                          type="button"
                          onClick={generateSummaryForManualRecipe}
                          disabled={isSummarizingManual}
                          className="text-xs text-emerald-600 dark:text-emerald-400 font-semibold flex items-center gap-1 hover:underline disabled:opacity-50"
                        >
                          {isSummarizingManual ? (
                            <>
                              <Loader2 size={12} className="animate-spin" /> Summarizing...
                            </>
                          ) : (
                            <>
                              <Sparkles size={12} /> Infer / Condense with Gemini
                            </>
                          )}
                        </button>
                      </div>
                      <textarea
                        placeholder="Short Summary (or click 'Infer / Condense with Gemini')"
                        value={manualRecipe.summary}
                        onChange={(e) =>
                          setManualRecipe({ ...manualRecipe, summary: e.target.value })
                        }
                        className="w-full p-3 border dark:border-gray-700 rounded-xl focus:ring-2 focus:ring-emerald-500 outline-none dark:bg-gray-800"
                        rows="2"
                      />
                    </div>

                    <div className="grid grid-cols-3 gap-4">
                      <div>
                        <label className="block text-xs text-gray-500 mb-1">Prep (min)</label>
                        <input
                          type="number"
                          value={manualRecipe.prep_time_minutes || ''}
                          onChange={(e) =>
                            setManualRecipe({
                              ...manualRecipe,
                              prep_time_minutes: parseInt(e.target.value) || 0
                            })
                          }
                          className="w-full p-3 border dark:border-gray-700 rounded-xl outline-none focus:ring-2 focus:ring-emerald-500 dark:bg-gray-800"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-gray-500 mb-1">Cook (min)</label>
                        <input
                          type="number"
                          value={manualRecipe.cook_time_minutes || ''}
                          onChange={(e) =>
                            setManualRecipe({
                              ...manualRecipe,
                              cook_time_minutes: parseInt(e.target.value) || 0
                            })
                          }
                          className="w-full p-3 border dark:border-gray-700 rounded-xl outline-none focus:ring-2 focus:ring-emerald-500 dark:bg-gray-800"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-gray-500 mb-1">Servings</label>
                        <input
                          type="number"
                          value={manualRecipe.servings || ''}
                          onChange={(e) =>
                            setManualRecipe({
                              ...manualRecipe,
                              servings: parseInt(e.target.value) || 1
                            })
                          }
                          className="w-full p-3 border dark:border-gray-700 rounded-xl outline-none focus:ring-2 focus:ring-emerald-500 dark:bg-gray-800"
                        />
                      </div>
                    </div>
                  </div>

                  <datalist id="ingredient-suggestions">
                    {suggestedIngredients.map((name, idx) => (
                      <option key={idx} value={name} />
                    ))}
                  </datalist>

                  <div>
                    <h3 className="font-bold mb-2 flex items-center justify-between">
                      Ingredients
                      <button
                        type="button"
                        onClick={() =>
                          setManualRecipe({
                            ...manualRecipe,
                            ingredients: [
                              ...manualRecipe.ingredients,
                              { amount: '', unit: '', name: '' }
                            ]
                          })
                        }
                        className="text-emerald-600 dark:text-emerald-400 text-sm flex items-center gap-1 hover:underline"
                      >
                        <Plus size={16} /> Add Row
                      </button>
                    </h3>
                    <div className="space-y-2">
                      {manualRecipe.ingredients.map((ing, index) => (
                        <div key={index} className="flex gap-2">
                          <input
                            type="text"
                            placeholder="Amt"
                            value={ing.amount}
                            onChange={(e) => {
                              const newIng = [...manualRecipe.ingredients];
                              newIng[index].amount = e.target.value;
                              setManualRecipe({ ...manualRecipe, ingredients: newIng });
                            }}
                            className="w-1/4 p-2 border dark:border-gray-700 rounded-lg outline-none focus:ring-2 focus:ring-emerald-500 dark:bg-gray-800"
                          />
                          <input
                            type="text"
                            placeholder="Unit"
                            value={ing.unit}
                            onChange={(e) => {
                              const newIng = [...manualRecipe.ingredients];
                              newIng[index].unit = e.target.value;
                              setManualRecipe({ ...manualRecipe, ingredients: newIng });
                            }}
                            className="w-1/4 p-2 border dark:border-gray-700 rounded-lg outline-none focus:ring-2 focus:ring-emerald-500 dark:bg-gray-800"
                          />
                          <input
                            type="text"
                            list="ingredient-suggestions"
                            placeholder="Ingredient *"
                            value={ing.name}
                            onChange={(e) => {
                              const newIng = [...manualRecipe.ingredients];
                              newIng[index].name = e.target.value;
                              setManualRecipe({ ...manualRecipe, ingredients: newIng });
                            }}
                            className="flex-1 p-2 border dark:border-gray-700 rounded-lg outline-none focus:ring-2 focus:ring-emerald-500 dark:bg-gray-800"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const newIng = manualRecipe.ingredients.filter((_, i) => i !== index);
                              setManualRecipe({ ...manualRecipe, ingredients: newIng });
                            }}
                            className="p-2 text-red-400 hover:bg-red-50 dark:hover:bg-red-900/30 rounded-lg"
                          >
                            <Trash2 size={20} />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div>
                    <h3 className="font-bold mb-2 flex items-center justify-between">
                      Instructions
                      <button
                        type="button"
                        onClick={() =>
                          setManualRecipe({
                            ...manualRecipe,
                            instructions: [...manualRecipe.instructions, '']
                          })
                        }
                        className="text-emerald-600 dark:text-emerald-400 text-sm flex items-center gap-1 hover:underline"
                      >
                        <Plus size={16} /> Add Step
                      </button>
                    </h3>
                    <div className="space-y-2">
                      {manualRecipe.instructions.map((step, index) => (
                        <div key={index} className="flex gap-2 items-start">
                          <span className="mt-2 text-gray-400 font-bold w-6">{index + 1}.</span>
                          <textarea
                            placeholder="Instruction step..."
                            value={step}
                            onChange={(e) => {
                              const newInst = [...manualRecipe.instructions];
                              newInst[index] = e.target.value;
                              setManualRecipe({ ...manualRecipe, instructions: newInst });
                            }}
                            className="flex-1 p-2 border dark:border-gray-700 rounded-lg outline-none focus:ring-2 focus:ring-emerald-500 resize-none dark:bg-gray-800"
                            rows="2"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const newInst = manualRecipe.instructions.filter(
                                (_, i) => i !== index
                              );
                              setManualRecipe({ ...manualRecipe, instructions: newInst });
                            }}
                            className="p-2 text-red-400 hover:bg-red-50 dark:hover:bg-red-900/30 rounded-lg mt-1"
                          >
                            <Trash2 size={20} />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div>
                    <h3 className="font-bold mb-2">Remarks / Notes</h3>
                    <textarea
                      placeholder="Personal tweaks, oven temperature adjustments, or remarks after making..."
                      value={manualRecipe.notes || ''}
                      onChange={(e) => setManualRecipe({ ...manualRecipe, notes: e.target.value })}
                      className="w-full p-3 border dark:border-gray-700 rounded-xl outline-none focus:ring-2 focus:ring-emerald-500 resize-none dark:bg-gray-800"
                      rows="3"
                    />
                  </div>

                  <button
                    onClick={saveManualRecipe}
                    disabled={isSavingManual || !manualRecipe.title || isUploadingImage}
                    className="w-full bg-emerald-600 text-white py-3 rounded-xl font-bold hover:bg-emerald-700 disabled:opacity-50 flex justify-center items-center mt-4 sticky bottom-0 shadow-lg"
                  >
                    {isSavingManual ? (
                      <Loader2 className="animate-spin" size={20} />
                    ) : manualRecipe.id ? (
                      'Save Changes'
                    ) : (
                      'Save Recipe'
                    )}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* RECIPE DETAIL MODAL (Clicking next to the recipe closes it) */}
        {isDetailModalOpen && selectedRecipe && (
          <div
            onClick={closeDetailModal}
            className="fixed inset-0 bg-black/70 flex items-center justify-center z-[100] p-0 md:p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="bg-white dark:bg-gray-900 w-full h-full md:h-auto md:max-h-[90vh] md:max-w-3xl md:rounded-2xl flex flex-col overflow-hidden relative"
            >
              {/* Close Button Top Right */}
              <button
                onClick={closeDetailModal}
                className="absolute top-4 right-4 z-[110] p-2 bg-black/50 hover:bg-black/80 text-white rounded-full transition backdrop-blur-sm"
              >
                <X size={24} />
              </button>

              <div className="overflow-y-auto flex-1 h-full relative no-scrollbar">
                {/* Multi-Photo Sticky Header Carousel */}
                {activeDetailImages.length > 0 && (
                  <div className="h-72 md:h-80 w-full bg-black flex-shrink-0 sticky top-0 z-0 group">
                    <img
                      src={activeDetailImages[safeActiveImageIndex]?.url}
                      alt={selectedRecipe.title}
                      onClick={() => setLightboxIndex(safeActiveImageIndex)}
                      className="w-full h-full object-cover opacity-90 cursor-zoom-in"
                    />

                    <button
                      type="button"
                      onClick={() => setLightboxIndex(safeActiveImageIndex)}
                      className="absolute top-4 left-4 z-20 p-2 bg-black/50 hover:bg-black/80 text-white rounded-full transition backdrop-blur-sm flex items-center gap-1.5 text-xs font-semibold"
                      title="View fullscreen"
                    >
                      <Maximize2 size={16} />
                      <span className="hidden sm:inline">Fullscreen</span>
                    </button>

                    {activeDetailImages.length > 1 && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            setActiveImageIndex(
                              (prev) =>
                                (prev - 1 + activeDetailImages.length) % activeDetailImages.length
                            )
                          }
                          className="absolute left-3 top-1/2 -translate-y-1/2 z-20 p-2 bg-black/50 hover:bg-black/80 text-white rounded-full transition"
                        >
                          <ChevronLeft size={20} />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setActiveImageIndex((prev) => (prev + 1) % activeDetailImages.length)
                          }
                          className="absolute right-3 top-1/2 -translate-y-1/2 z-20 p-2 bg-black/50 hover:bg-black/80 text-white rounded-full transition"
                        >
                          <ChevronRight size={20} />
                        </button>

                        <div className="absolute bottom-20 md:bottom-4 left-1/2 -translate-x-1/2 z-20 flex gap-1.5 bg-black/40 px-2.5 py-1 rounded-full backdrop-blur-sm">
                          {activeDetailImages.map((_, idx) => (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => setActiveImageIndex(idx)}
                              className={`w-2 h-2 rounded-full transition ${
                                idx === safeActiveImageIndex ? 'bg-white scale-125' : 'bg-white/50'
                              }`}
                            />
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                )}

                {/* Overlapping Content Container */}
                <div
                  className={`relative z-10 bg-white dark:bg-gray-900 ${
                    activeDetailImages.length > 0
                      ? '-mt-16 pt-8 rounded-t-3xl md:-mt-0 md:rounded-t-none md:pt-6'
                      : 'pt-16'
                  } px-6 pb-0 border-b dark:border-gray-800 shadow-[0_-10px_20px_rgba(0,0,0,0.1)] md:shadow-none`}
                >
                  {activeDetailImages.length > 1 && (
                    <div className="flex gap-2 mb-4 overflow-x-auto pb-1 no-scrollbar">
                      {activeDetailImages.map((img, idx) => (
                        <button
                          key={img.filename}
                          type="button"
                          onClick={() => setActiveImageIndex(idx)}
                          className={`w-14 h-14 rounded-lg overflow-hidden flex-shrink-0 border-2 transition ${
                            idx === safeActiveImageIndex
                              ? 'border-emerald-500 scale-105'
                              : 'border-transparent opacity-70 hover:opacity-100'
                          }`}
                        >
                          <img
                            src={img.url}
                            alt=""
                            loading="lazy"
                            className="w-full h-full object-cover"
                          />
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Category, Rating, Already Made & Freeze Shortcut */}
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <div className="flex items-center gap-2">
                      {selectedRecipe.category && (
                        <span className="bg-emerald-100 dark:bg-emerald-900/50 text-emerald-800 dark:text-emerald-300 text-xs font-bold px-3 py-1 rounded-full">
                          {selectedRecipe.category}
                        </span>
                      )}

                      <div className="flex items-center gap-0.5">
                        {[1, 2, 3, 4, 5].map((star) => (
                          <button
                            key={star}
                            type="button"
                            onClick={() => handleQuickRating(selectedRecipe.id, star)}
                            className="p-0.5 hover:scale-110 transition-transform"
                            title={`Rate ${star} star${star > 1 ? 's' : ''}`}
                          >
                            <Star
                              size={18}
                              className={
                                star <= (selectedRecipe.rating || 0)
                                  ? 'fill-amber-400 text-amber-400'
                                  : 'text-gray-300 dark:text-gray-600'
                              }
                            />
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleSendRecipeToFreezer(selectedRecipe)}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-100 text-sky-800 hover:bg-sky-200 dark:bg-sky-900/50 dark:text-sky-300 dark:hover:bg-sky-900/70 text-xs font-bold transition"
                        title="Portie(s) van dit recept toevoegen aan de diepvries"
                      >
                        <Snowflake size={14} /> In diepvries steken
                      </button>

                      <label className="flex items-center gap-2 px-3 py-1.5 rounded-xl border dark:border-gray-700 cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-800 transition select-none">
                        <input
                          type="checkbox"
                          checked={Boolean(selectedRecipe.made)}
                          onChange={() => handleQuickToggleMade(selectedRecipe.id)}
                          className="w-4 h-4 text-emerald-600 rounded"
                        />
                        <span className="text-sm font-semibold dark:text-gray-200">Already made</span>
                      </label>
                    </div>
                  </div>

                  <h2 className="text-3xl font-bold dark:text-white">{selectedRecipe.title}</h2>
                  {selectedRecipe.summary && (
                    <p className="text-gray-500 dark:text-gray-400 text-sm mt-2">
                      {selectedRecipe.summary}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-4 mt-3 text-gray-600 dark:text-gray-400">
                    <span className="flex items-center gap-1">
                      <Clock size={16} />{' '}
                      {(selectedRecipe.prep_time_minutes || 0) +
                        (selectedRecipe.cook_time_minutes || 0)}{' '}
                      min
                    </span>
                    <span className="flex items-center gap-1">
                      <Users size={16} /> Base: {selectedRecipe.servings || 1} servings
                    </span>
                  </div>

                  {/* Tabs */}
                  <div className="flex gap-6 mt-6 border-b dark:border-gray-800">
                    <button
                      onClick={() => setDetailTab('recipe')}
                      className={`pb-3 font-bold transition-colors border-b-2 ${
                        detailTab === 'recipe'
                          ? 'border-emerald-500 text-emerald-600 dark:text-emerald-400'
                          : 'border-transparent text-gray-500 hover:text-gray-800 dark:hover:text-gray-300'
                      }`}
                    >
                      Recipe
                    </button>
                    <button
                      onClick={() => setDetailTab('manage')}
                      className={`pb-3 font-bold transition-colors border-b-2 ${
                        detailTab === 'manage'
                          ? 'border-emerald-500 text-emerald-600 dark:text-emerald-400'
                          : 'border-transparent text-gray-500 hover:text-gray-800 dark:hover:text-gray-300'
                      }`}
                    >
                      Manage
                    </button>
                  </div>
                </div>

                {/* Tab Content */}
                <div className="relative z-10 bg-white dark:bg-gray-900 min-h-[50vh]">
                  {detailTab === 'recipe' ? (
                    <div className="p-6 space-y-8">
                      <div className="grid md:grid-cols-3 gap-8">
                        {/* Ingredients with Portion Scaler & Pantry Check */}
                        <div className="md:col-span-1">
                          <div className="flex items-center justify-between mb-3 border-b dark:border-gray-800 pb-2">
                            <h3 className="font-bold text-xl dark:text-white">Ingredients</h3>
                          </div>

                          <div className="flex items-center justify-between bg-gray-50 dark:bg-gray-800/80 p-2.5 rounded-xl border dark:border-gray-700 mb-4">
                            <span className="text-xs font-semibold text-gray-500 dark:text-gray-400">
                              Persons:
                            </span>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setTargetServings((s) => Math.max(1, s - 1))}
                                className="w-7 h-7 rounded-lg bg-white dark:bg-gray-700 border dark:border-gray-600 font-bold flex items-center justify-center hover:bg-gray-100 dark:hover:bg-gray-600"
                              >
                                -
                              </button>
                              <span className="font-bold text-base w-6 text-center dark:text-white">
                                {targetServings}
                              </span>
                              <button
                                type="button"
                                onClick={() => setTargetServings((s) => s + 1)}
                                className="w-7 h-7 rounded-lg bg-white dark:bg-gray-700 border dark:border-gray-600 font-bold flex items-center justify-center hover:bg-gray-100 dark:hover:bg-gray-600"
                              >
                                +
                              </button>
                              {targetServings !== (selectedRecipe.servings || 1) && (
                                <button
                                  type="button"
                                  onClick={() => setTargetServings(selectedRecipe.servings || 1)}
                                  className="p-1 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-900/30 rounded"
                                  title="Reset to original servings"
                                >
                                  <RotateCcw size={14} />
                                </button>
                              )}
                            </div>
                          </div>

                          <ul className="space-y-3">
                            {selectedRecipe.ingredients?.map((ing, i) => {
                              const scaledAmt = scaleAmount(
                                ing.amount,
                                selectedRecipe.servings || 1,
                                targetServings
                              );
                              const isScaled =
                                targetServings !== (selectedRecipe.servings || 1) &&
                                scaledAmt !== ing.amount;
                              const inPantry = isIngredientInPantry(ing.name);

                              return (
                                <li key={i} className="flex items-start gap-2">
                                  <input
                                    type="checkbox"
                                    className="mt-1 w-4 h-4 text-emerald-600 rounded"
                                  />
                                  <span className="text-gray-700 dark:text-gray-300 flex-1">
                                    <strong
                                      className={
                                        isScaled ? 'text-emerald-600 dark:text-emerald-400' : ''
                                      }
                                    >
                                      {scaledAmt} {ing.unit}
                                    </strong>{' '}
                                    {ing.name}
                                    {inPantry && (
                                      <span
                                        className="ml-1.5 inline-flex items-center text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300"
                                        title="Op voorraad in je keukenkast"
                                      >
                                        in kast
                                      </span>
                                    )}
                                  </span>
                                </li>
                              );
                            })}
                          </ul>
                        </div>

                        {/* Instructions */}
                        <div className="md:col-span-2">
                          <h3 className="font-bold text-xl mb-4 border-b dark:border-gray-800 pb-2 dark:text-white">
                            Instructions
                          </h3>
                          <ol className="space-y-5">
                            {selectedRecipe.instructions?.map((step, i) => (
                              <li key={i} className="flex gap-4">
                                <span className="flex-shrink-0 w-8 h-8 rounded-full bg-emerald-100 dark:bg-emerald-900/50 text-emerald-700 dark:text-emerald-400 flex items-center justify-center font-bold">
                                  {i + 1}
                                </span>
                                <p className="text-gray-700 dark:text-gray-300 pt-1 leading-relaxed">
                                  {step}
                                </p>
                              </li>
                            ))}
                          </ol>
                        </div>
                      </div>

                      {/* Post-Cooking Remarks */}
                      <div className="pt-6 border-t dark:border-gray-800">
                        <div className="flex items-center justify-between mb-2">
                          <h3 className="font-bold text-lg dark:text-white flex items-center gap-2">
                            <StickyNote size={18} className="text-emerald-500" /> Remarks & Cooking
                            Notes
                          </h3>
                          {noteSavedFeedback && (
                            <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                              ✓ Note saved
                            </span>
                          )}
                        </div>
                        <textarea
                          value={noteDraft}
                          onChange={(e) => setNoteDraft(e.target.value)}
                          placeholder="Add remarks after making this recipe (e.g. seasoning tweaks, cooking time adjustments, what to pair it with)..."
                          rows="3"
                          className="w-full p-3 border dark:border-gray-700 rounded-xl focus:ring-2 focus:ring-emerald-500 outline-none resize-none dark:bg-gray-800 dark:text-gray-100 text-sm"
                        />
                        <div className="flex justify-end mt-2">
                          <button
                            type="button"
                            onClick={handleSaveNote}
                            disabled={isSavingNote || noteDraft === (selectedRecipe.notes || '')}
                            className="bg-emerald-600 text-white px-4 py-2 rounded-xl text-sm font-bold hover:bg-emerald-700 disabled:opacity-40 flex items-center gap-1.5 transition"
                          >
                            {isSavingNote ? (
                              <Loader2 size={15} className="animate-spin" />
                            ) : (
                              <Save size={15} />
                            )}
                            Save Remarks
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="p-6 space-y-8 max-w-lg mx-auto text-center mt-4">
                      <div>
                        <h3 className="text-xl font-bold dark:text-white mb-2">Edit Recipe</h3>
                        <p className="text-gray-500 dark:text-gray-400 mb-5 text-sm">
                          Update ingredients, category, rating, remarks, or manage recipe photos.
                        </p>
                        <button
                          onClick={() => startEditing(selectedRecipe)}
                          className="w-full bg-emerald-100 text-emerald-700 hover:bg-emerald-200 py-3 rounded-xl font-bold flex items-center justify-center gap-2 transition dark:bg-emerald-900/40 dark:text-emerald-400 dark:hover:bg-emerald-900/60"
                        >
                          <Edit2 size={18} /> Edit Details
                        </button>
                      </div>
                      <div className="pt-8 border-t dark:border-gray-800">
                        <h3 className="text-xl font-bold text-red-500 mb-2">Danger Zone</h3>
                        <p className="text-gray-500 dark:text-gray-400 mb-5 text-sm">
                          Permanently delete this recipe. This action cannot be undone.
                        </p>
                        <button
                          onClick={() => deleteRecipe(selectedRecipe.id)}
                          className="w-full bg-red-100 text-red-600 hover:bg-red-200 py-3 rounded-xl font-bold flex items-center justify-center gap-2 transition dark:bg-red-900/30 dark:text-red-400 dark:hover:bg-red-900/50"
                        >
                          <Trash2 size={18} /> Delete Recipe
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* FULLSCREEN IMAGE LIGHTBOX */}
        {lightboxIndex !== null && activeDetailImages[lightboxIndex] && (
          <div
            onClick={() => setLightboxIndex(null)}
            className="fixed inset-0 bg-black/95 z-[200] flex items-center justify-center p-4 select-none"
          >
            <button
              type="button"
              onClick={() => setLightboxIndex(null)}
              className="absolute top-4 right-4 p-2.5 bg-white/15 hover:bg-white/30 text-white rounded-full transition"
              title="Close fullscreen (Esc)"
            >
              <X size={26} />
            </button>

            {activeDetailImages.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setLightboxIndex(
                      (prev) => (prev - 1 + activeDetailImages.length) % activeDetailImages.length
                    );
                  }}
                  className="absolute left-4 top-1/2 -translate-y-1/2 p-3 bg-white/15 hover:bg-white/30 text-white rounded-full transition"
                  title="Previous photo"
                >
                  <ChevronLeft size={28} />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setLightboxIndex((prev) => (prev + 1) % activeDetailImages.length);
                  }}
                  className="absolute right-4 top-1/2 -translate-y-1/2 p-3 bg-white/15 hover:bg-white/30 text-white rounded-full transition"
                  title="Next photo"
                >
                  <ChevronRight size={28} />
                </button>
              </>
            )}

            <img
              src={activeDetailImages[lightboxIndex].url}
              alt={selectedRecipe?.title || 'Recipe photo'}
              onClick={(e) => e.stopPropagation()}
              className="max-h-[90vh] max-w-[92vw] object-contain rounded-lg shadow-2xl"
            />

            {activeDetailImages.length > 1 && (
              <div className="absolute bottom-5 left-1/2 -translate-x-1/2 bg-black/60 text-white text-sm font-medium px-3.5 py-1 rounded-full">
                {lightboxIndex + 1} / {activeDetailImages.length}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}