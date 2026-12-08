import React, { useState, useEffect, useRef } from 'react';
import { supabase } from './supabaseClient';
import { APIProvider, Map, AdvancedMarker, Pin } from '@vis.gl/react-google-maps';
import {
  MapPin,
  MessageSquare,
  Plus,
  Send,
  LogOut,
  SlidersHorizontal,
  Navigation,
  X
} from 'lucide-react';

function getDistanceMeters(lat1, lon1, lat2, lon2) {
  if (!lat1 || !lon1 || !lat2 || !lon2) return 0;
  const R = 6371e3;
  const p1 = (Number(lat1) * Math.PI) / 180;
  const p2 = (Number(lat2) * Math.PI) / 180;
  const dp = ((Number(lat2) - Number(lat1)) * Math.PI) / 180;
  const dl = ((Number(lon2) - Number(lon1)) * Math.PI) / 180;
  const a =
    Math.sin(dp / 2) * Math.sin(dp / 2) +
    Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) * Math.sin(dl / 2);
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

const ALL_INTERESTS = [
  'Kava',
  'Šunys',
  'Bėgimas',
  'Knygos',
  'Augalai',
  'Tapyba',
  'Dviračiai',
  'Kinas',
  'Pagalba'
];
const CATEGORIES = ['Visi', 'Pagalba', 'Dalinuosi', 'Renginiai', 'Gyvūnai'];
const POST_CATEGORIES = ['Pagalba', 'Dalinuosi', 'Renginiai', 'Gyvūnai'];

export default function App() {
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [authScreen, setAuthScreen] = useState('INTRO'); // INTRO | LOGIN | REGISTER | LOCATION
  const [activeTab, setActiveTab] = useState('MAP'); // MAP | FEED | COMMUNITY | MESSAGES | PROFILE
  const [loading, setLoading] = useState(true);

  const [neighbors, setNeighbors] = useState([]);
  const [posts, setPosts] = useState([]);
  const [messages, setMessages] = useState([]);

  const [maxDistance, setMaxDistance] = useState(1500);
  const [selectedCategory, setSelectedCategory] = useState('Visi');
  const [selectedInterest, setSelectedInterest] = useState('');
  const [showFilters, setShowFilters] = useState(false);

  const [selectedNeighbor, setSelectedNeighbor] = useState(null);
  const [selectedPost, setSelectedPost] = useState(null);
  const [activeChatUser, setActiveChatUser] = useState(null);
  const [chatText, setChatText] = useState('');
  const [showNewPost, setShowNewPost] = useState(false);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [age, setAge] = useState('30');
  const [gender, setGender] = useState('Moteris');
  const [bio, setBio] = useState('');
  const [interests, setInterests] = useState(['Kava', 'Augalai']);
  const [authError, setAuthError] = useState('');

  const [postTitle, setPostTitle] = useState('');
  const [postContent, setPostContent] = useState('');
  const [postCategory, setPostCategory] = useState('Pagalba');

  const chatEndRef = useRef(null);
  const googleMapsApiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      if (session) fetchUserProfile(session.user.id);
      else setLoading(false);
    });

    const {
      data: { subscription }
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
      if (session) fetchUserProfile(session.user.id);
      else {
        setProfile(null);
        setLoading(false);
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  const fetchUserProfile = async (userId) => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle();

      if (error) {
        console.error('Profilio užklausos klaida:', error);
      }

      if (data) {
        setProfile(data);
        if (!data.lat || !data.lng) {
          setAuthScreen('LOCATION');
        } else {
          await loadCommunityData();
        }
      } else {
        setAuthScreen('LOCATION');
      }
    } finally {
      setLoading(false);
    }
  };

  const loadCommunityData = async () => {
    const [profsRes, pstsRes, msgsRes] = await Promise.all([
      supabase.from('profiles').select('*'),
      supabase
        .from('posts')
        .select('*, profiles(full_name, avatar_url)')
        .order('created_at', { ascending: false }),
      supabase.from('messages').select('*').order('created_at', { ascending: true })
    ]);

    if (!profsRes.error && profsRes.data) setNeighbors(profsRes.data);
    if (!pstsRes.error && pstsRes.data) setPosts(pstsRes.data);
    if (!msgsRes.error && msgsRes.data) setMessages(msgsRes.data);
  };

  useEffect(() => {
    if (!session) return;
    const channel = supabase
      .channel('kaimynas-realtime')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages' },
        (payload) => {
          setMessages((prev) =>
            prev.some((m) => m.id === payload.new.id) ? prev : [...prev, payload.new]
          );
        }
      )
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'posts' }, () => {
        loadCommunityData();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [session]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, activeChatUser]);

  const handleRegister = async (e) => {
    e.preventDefault();
    setAuthError('');
    const { data, error } = await supabase.auth.signUp({ email, password });
    if (error) return setAuthError(error.message);

    if (data.user) {
      const avatar = `https://api.dicebear.com/7.x/notionists/svg?seed=${encodeURIComponent(
        fullName || email
      )}`;
      await supabase.from('profiles').upsert(
        {
          id: data.user.id,
          full_name: fullName || 'Kaimynas',
          age: parseInt(age, 10) || 30,
          gender,
          bio,
          interests,
          avatar_url: avatar
        },
        { onConflict: 'id' }
      );
      setAuthScreen('LOCATION');
    }
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    setAuthError('');
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) setAuthError('Neteisingas el. paštas arba slaptažodis');
  };

  const handleDetectLocation = () => {
    if (!navigator.geolocation) {
      alert('Jūsų naršyklė nepalaiko GPS vietos nustatymo.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude, longitude } = pos.coords;
        await supabase.from('profiles').upsert(
          {
            id: session.user.id,
            lat: latitude,
            lng: longitude
          },
          { onConflict: 'id' }
        );
        await fetchUserProfile(session.user.id);
      },
      () => {
        alert(
          'Nepavyko gauti GPS. Patikrinkite, ar naršyklėje ir įrenginyje įjungtas vietos nustatymas.'
        );
      },
      { enableHighAccuracy: true }
    );
  };

  const handleCreatePost = async (e) => {
    e.preventDefault();
    if (!postTitle.trim() || !profile?.lat || !profile?.lng) return;

    const jitterLat = Number(profile.lat) + (Math.random() - 0.5) * 0.0002;
    const jitterLng = Number(profile.lng) + (Math.random() - 0.5) * 0.0002;

    await supabase.from('posts').insert({
      user_id: session.user.id,
      category: postCategory,
      title: postTitle.trim(),
      content: postContent.trim(),
      lat: jitterLat,
      lng: jitterLng
    });

    setPostTitle('');
    setPostContent('');
    setShowNewPost(false);
    await loadCommunityData();
  };

  const handleSendMessage = async (e) => {
    e.preventDefault();
    if (!chatText.trim() || !activeChatUser) return;
    const text = chatText.trim();
    setChatText('');

    await supabase.from('messages').insert({
      sender_id: session.user.id,
      receiver_id: activeChatUser.id,
      content: text
    });
  };

  const handleLogout = async () => {
    await supabase.auth.signOut();
    setProfile(null);
    setActiveChatUser(null);
    setSelectedNeighbor(null);
    setSelectedPost(null);
    setAuthScreen('INTRO');
  };

  const toggleInterest = (item) => {
    setInterests((prev) =>
      prev.includes(item) ? prev.filter((i) => i !== item) : [...prev, item]
    );
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-orange-500 text-white font-bold text-xl">
        KAIMYNAS.LT kraunasi...
      </div>
    );
  }

  // ==========================================
  // 1. NEPRISIJUNGUSIO VARTOTOJO EKRANAI
  // ==========================================
  if (!session || !profile?.lat || !profile?.lng) {
    return (
      <div className="max-w-md mx-auto min-h-screen bg-white shadow-xl flex flex-col justify-between">
        {authScreen === 'INTRO' && (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center bg-gradient-to-b from-orange-50 to-white">
            <div className="w-24 h-24 rounded-3xl bg-orange-500 flex items-center justify-center shadow-lg shadow-orange-200 mb-6">
              <MapPin className="w-12 h-12 text-white" />
            </div>
            <h1 className="text-3xl font-black tracking-tight text-stone-800">
              KAIMYNAS<span className="text-orange-500">.LT</span>
            </h1>
            <p className="text-stone-500 mt-3 text-sm leading-relaxed">
              Susipažink su savo namo ir rajono kaimynais, dalinkis daiktais, pagalba bei idėjomis čia ir dabar.
            </p>
            <div className="w-full space-y-3 mt-10">
              <button
                onClick={() => setAuthScreen('REGISTER')}
                className="w-full py-4 bg-orange-500 text-white font-bold rounded-2xl shadow-md hover:bg-orange-600 transition"
              >
                Sukurti paskyrą
              </button>
              <button
                onClick={() => setAuthScreen('LOGIN')}
                className="w-full py-4 bg-orange-50 text-orange-600 font-bold rounded-2xl hover:bg-orange-100 transition"
              >
                Jau turiu paskyrą
              </button>
            </div>
          </div>
        )}

        {authScreen === 'LOGIN' && (
          <form onSubmit={handleLogin} className="p-8 flex-1 flex flex-col justify-center">
            <h2 className="text-2xl font-black text-stone-800 mb-2">Sveiki sugrįžę!</h2>
            <p className="text-sm text-stone-500 mb-6">Prisijunkite prie savo kaimynystės</p>
            {authError && (
              <div className="p-3 mb-4 bg-red-50 text-red-600 text-xs rounded-xl">{authError}</div>
            )}
            <input
              type="email"
              required
              placeholder="El. paštas"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full p-4 mb-3 bg-stone-100 rounded-2xl text-sm outline-none focus:ring-2 focus:ring-orange-400"
            />
            <input
              type="password"
              required
              placeholder="Slaptažodis"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full p-4 mb-6 bg-stone-100 rounded-2xl text-sm outline-none focus:ring-2 focus:ring-orange-400"
            />
            <button
              type="submit"
              className="w-full py-4 bg-orange-500 text-white font-bold rounded-2xl shadow-md"
            >
              Prisijungti
            </button>
            <button
              type="button"
              onClick={() => setAuthScreen('REGISTER')}
              className="mt-4 text-xs text-stone-500 text-center"
            >
              Neturite paskyros? <span className="text-orange-500 font-bold">Registruotis</span>
            </button>
          </form>
        )}

        {authScreen === 'REGISTER' && (
          <form onSubmit={handleRegister} className="p-6 flex-1 overflow-y-auto">
            <h2 className="text-2xl font-black text-stone-800 mb-1">Registracija</h2>
            <p className="text-xs text-stone-500 mb-5">Užpildykite profilį, kad kaimynai jus pažintų</p>
            {authError && (
              <div className="p-3 mb-4 bg-red-50 text-red-600 text-xs rounded-xl">{authError}</div>
            )}
            <div className="space-y-3">
              <input
                type="text"
                required
                placeholder="Vardas"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full p-3.5 bg-stone-100 rounded-2xl text-sm outline-none"
              />
              <input
                type="email"
                required
                placeholder="El. paštas"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full p-3.5 bg-stone-100 rounded-2xl text-sm outline-none"
              />
              <input
                type="password"
                required
                minLength={6}
                placeholder="Slaptažodis (min. 6 simboliai)"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full p-3.5 bg-stone-100 rounded-2xl text-sm outline-none"
              />
              <div className="grid grid-cols-2 gap-3">
                <input
                  type="number"
                  placeholder="Amžius"
                  value={age}
                  onChange={(e) => setAge(e.target.value)}
                  className="p-3.5 bg-stone-100 rounded-2xl text-sm outline-none"
                />
                <select
                  value={gender}
                  onChange={(e) => setGender(e.target.value)}
                  className="p-3.5 bg-stone-100 rounded-2xl text-sm outline-none"
                >
                  <option value="Moteris">Moteris</option>
                  <option value="Vyras">Vyras</option>
                </select>
              </div>
              <textarea
                rows={2}
                placeholder="Trumpai apie save"
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                className="w-full p-3.5 bg-stone-100 rounded-2xl text-sm outline-none"
              />
              <div>
                <p className="text-xs font-bold text-stone-600 mb-2">Pomėgiai:</p>
                <div className="flex flex-wrap gap-1.5">
                  {ALL_INTERESTS.map((item) => (
                    <button
                      type="button"
                      key={item}
                      onClick={() => toggleInterest(item)}
                      className={`px-3 py-1.5 rounded-full text-xs font-medium transition ${
                        interests.includes(item)
                          ? 'bg-orange-500 text-white'
                          : 'bg-stone-100 text-stone-600'
                      }`}
                    >
                      {item}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <button
              type="submit"
              className="w-full py-4 mt-6 bg-orange-500 text-white font-bold rounded-2xl shadow-md"
            >
              Tęsti
            </button>
          </form>
        )}

        {authScreen === 'LOCATION' && (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
            <div className="w-20 h-20 rounded-full bg-orange-100 text-orange-500 flex items-center justify-center mb-6">
              <Navigation className="w-10 h-10" />
            </div>
            <h2 className="text-2xl font-black text-stone-800">Vietovės nustatymas</h2>
            <p className="text-sm text-stone-500 mt-3 leading-relaxed">
              Kad parodytume kaimynus ir skelbimus jūsų spinduliu, leiskite programėlei nustatyti jūsų GPS vietą.
            </p>
            <button
              onClick={handleDetectLocation}
              className="w-full py-4 mt-8 bg-orange-500 text-white font-bold rounded-2xl shadow-lg hover:bg-orange-600 transition"
            >
              Nustatyti mano vietą per GPS
            </button>
          </div>
        )}
      </div>
    );
  }

  // ==========================================
  // 2. FILTRUOTI DUOMENYS PRISIJUNGUSIAM
  // ==========================================
  const userLat = Number(profile.lat);
  const userLng = Number(profile.lng);

  const otherNeighbors = neighbors
    .filter((n) => n.id !== session.user.id && n.lat && n.lng)
    .map((n) => ({
      ...n,
      distance: getDistanceMeters(userLat, userLng, n.lat, n.lng)
    }))
    .filter((n) => n.distance <= maxDistance)
    .filter((n) => !selectedInterest || n.interests?.includes(selectedInterest))
    .sort((a, b) => a.distance - b.distance);

  const filteredPosts = posts
    .filter((p) => p.lat && p.lng)
    .map((p) => ({
      ...p,
      distance: getDistanceMeters(userLat, userLng, p.lat, p.lng)
    }))
    .filter((p) => p.distance <= maxDistance)
    .filter((p) => selectedCategory === 'Visi' || p.category === selectedCategory);

  const currentChatMessages = activeChatUser
    ? messages.filter(
        (m) =>
          (m.sender_id === session.user.id && m.receiver_id === activeChatUser.id) ||
          (m.sender_id === activeChatUser.id && m.receiver_id === session.user.id)
      )
    : [];

  // ==========================================
  // 3. PAGRINDINĖ APLIKACIJA
  // ==========================================
  return (
    <div className="max-w-md mx-auto h-screen bg-stone-50 shadow-2xl flex flex-col relative overflow-hidden">
      {/* VIRŠUTINĖ JUOSTA */}
      <header className="bg-white px-4 py-3 flex items-center justify-between border-b border-stone-100 z-20">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-orange-500 flex items-center justify-center text-white">
            <MapPin className="w-5 h-5" />
          </div>
          <span className="font-black text-stone-800 tracking-tight">
            KAIMYNAS<span className="text-orange-500">.LT</span>
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowNewPost(true)}
            className="flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-bold bg-orange-500 text-white hover:bg-orange-600 transition"
          >
            <Plus className="w-3.5 h-3.5" />
            Skelbimas
          </button>
          <button
            onClick={() => setShowFilters(!showFilters)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold transition ${
              showFilters ? 'bg-stone-800 text-white' : 'bg-orange-50 text-orange-600'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            {maxDistance} m
          </button>
        </div>
      </header>

      {/* FILTRAI */}
      {showFilters && (
        <div className="bg-white px-4 py-3 border-b border-stone-200 shadow-md z-20 space-y-3">
          <div>
            <div className="flex justify-between text-xs font-bold text-stone-700 mb-1">
              <span>Paieškos spindulys</span>
              <span className="text-orange-500">{maxDistance} m</span>
            </div>
            <input
              type="range"
              min="100"
              max="5000"
              step="100"
              value={maxDistance}
              onChange={(e) => setMaxDistance(Number(e.target.value))}
              className="w-full accent-orange-500"
            />
          </div>
          <div className="flex gap-1.5 overflow-x-auto pb-1">
            <button
              onClick={() => setSelectedInterest('')}
              className={`px-2.5 py-1 rounded-full text-xs whitespace-nowrap ${
                !selectedInterest ? 'bg-stone-800 text-white' : 'bg-stone-100 text-stone-600'
              }`}
            >
              Visi pomėgiai
            </button>
            {ALL_INTERESTS.map((int) => (
              <button
                key={int}
                onClick={() => setSelectedInterest(int)}
                className={`px-2.5 py-1 rounded-full text-xs whitespace-nowrap ${
                  selectedInterest === int
                    ? 'bg-orange-500 text-white'
                    : 'bg-stone-100 text-stone-600'
                }`}
              >
                {int}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* PAGRINDINIS TURINYS */}
      <main className="flex-1 overflow-y-auto relative">
        {/* --- ŽEMĖLAPIS (GOOGLE MAPS) --- */}
        {activeTab === 'MAP' && (
          <div className="h-full w-full relative">
            {!googleMapsApiKey ? (
              <div className="h-full flex items-center justify-center p-6 text-center text-sm text-stone-600">
                Trūksta <code className="mx-1 font-bold">VITE_GOOGLE_MAPS_API_KEY</code> aplinkos kintamojo.
              </div>
            ) : (
              <APIProvider apiKey={googleMapsApiKey}>
                  {/* Mano vieta */}
                  <AdvancedMarker position={{ lat: userLat, lng: userLng }}>
                    <Pin background="#1C1917" borderColor="#FFFFFF" glyphColor="#FFFFFF" />
                  </AdvancedMarker>

                  {/* Kaimynai */}
                  {otherNeighbors.map((n) => (
                    <AdvancedMarker
                      key={n.id}
                      position={{ lat: Number(n.lat), lng: Number(n.lng) }}
                      onClick={() => {
                        setSelectedPost(null);
                        setSelectedNeighbor(n);
                      }}
                    >
                      <Pin background="#F97316" borderColor="#FFFFFF" glyphColor="#FFFFFF" />
                    </AdvancedMarker>
                  ))}

                  {/* Skelbimai */}
                  {filteredPosts.map((p) => (
                    <AdvancedMarker
                      key={p.id}
                      position={{ lat: Number(p.lat), lng: Number(p.lng) }}
                      onClick={() => {
                        setSelectedNeighbor(null);
                        setSelectedPost(p);
                      }}
                    >
                      <Pin background="#2563EB" borderColor="#FFFFFF" glyphColor="#FFFFFF" />
                    </AdvancedMarker>
                  ))}
                </Map>
              </APIProvider>
            )}

            {/* Pasirinkto kaimyno kortelė */}
            {selectedNeighbor && (
              <div className="absolute bottom-4 left-4 right-4 bg-white p-4 rounded-3xl shadow-xl z-20 flex items-center justify-between border border-stone-100">
                <div className="flex items-center gap-3">
                  <img
                    src={selectedNeighbor.avatar_url}
                    alt=""
                    className="w-12 h-12 rounded-2xl bg-orange-100"
                  />
                  <div>
                    <h4 className="font-bold text-stone-800 text-sm">
                      {selectedNeighbor.full_name}, {selectedNeighbor.age}
                    </h4>
                    <p className="text-xs text-orange-500 font-semibold">
                      Atstumas: {selectedNeighbor.distance} m
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      setActiveChatUser(selectedNeighbor);
                      setActiveTab('MESSAGES');
                      setSelectedNeighbor(null);
                    }}
                    className="px-4 py-2 bg-orange-500 text-white text-xs font-bold rounded-xl"
                  >
                    Rašyti
                  </button>
                  <button
                    onClick={() => setSelectedNeighbor(null)}
                    className="p-1 text-stone-400"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            {/* Pasirinkto skelbimo kortelė */}
            {selectedPost && (
              <div className="absolute bottom-4 left-4 right-4 bg-white p-4 rounded-3xl shadow-xl z-20 border border-stone-100">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="text-[11px] font-bold text-blue-600">{selectedPost.category}</span>
                    <h4 className="font-bold text-stone-800 text-sm mt-0.5">{selectedPost.title}</h4>
                    <p className="text-xs text-stone-600 mt-1">{selectedPost.content}</p>
                    <p className="text-[11px] text-stone-400 mt-1.5">
                      {selectedPost.profiles?.full_name || 'Kaimynas'} • už {selectedPost.distance} m
                    </p>
                  </div>
                  <button onClick={() => setSelectedPost(null)} className="p-1 text-stone-400">
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* --- SRAUTAS (SKELBIMAI) --- */}
        {activeTab === 'FEED' && (
          <div className="p-4 space-y-4">
            <div className="flex gap-2 overflow-x-auto pb-1">
              {CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-bold whitespace-nowrap ${
                    selectedCategory === cat
                      ? 'bg-orange-500 text-white'
                      : 'bg-white text-stone-600 border border-stone-200'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            {filteredPosts.length === 0 ? (
              <div className="text-center py-12 text-stone-400 text-sm">
                Šiame spindulyje kol kas nėra skelbimų.
              </div>
            ) : (
              filteredPosts.map((post) => (
                <div
                  key={post.id}
                  className="bg-white p-4 rounded-3xl shadow-sm border border-stone-100"
                >
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2.5">
                      <img
                        src={post.profiles?.avatar_url}
                        alt=""
                        className="w-9 h-9 rounded-full bg-orange-100"
                      />
                      <div>
                        <p className="text-xs font-bold text-stone-800">
                          {post.profiles?.full_name || 'Kaimynas'}
                        </p>
                        <p className="text-[11px] text-stone-400">už {post.distance} m</p>
                      </div>
                    </div>
                    <span className="px-2.5 py-1 bg-orange-50 text-orange-600 text-[11px] font-bold rounded-full">
                      {post.category}
                    </span>
                  </div>
                  <h3 className="font-bold text-stone-800 text-sm mt-2">{post.title}</h3>
                  <p className="text-xs text-stone-600 mt-1 leading-relaxed">{post.content}</p>
                </div>
              ))
            )}
          </div>
        )}

        {/* --- BENDRUOMENĖ (KAIMYNAI) --- */}
        {activeTab === 'COMMUNITY' && (
          <div className="p-4 space-y-3">
            <h2 className="font-black text-stone-800 text-lg">
              Kaimynai šalia ({otherNeighbors.length})
            </h2>
            {otherNeighbors.map((n) => (
              <div
                key={n.id}
                className="bg-white p-4 rounded-3xl shadow-sm border border-stone-100"
              >
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-3">
                    <img
                      src={n.avatar_url}
                      alt=""
                      className="w-14 h-14 rounded-2xl bg-orange-100"
                    />
                    <div>
                      <h3 className="font-bold text-stone-800">
                        {n.full_name}, {n.age}
                      </h3>
                      <p className="text-xs text-orange-500 font-bold">
                        už {n.distance} m nuo jūsų
                      </p>
                      <p className="text-xs text-stone-500 mt-1">{n.bio}</p>
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5 mt-3">
                  {n.interests?.map((tag) => (
                    <span
                      key={tag}
                      className="px-2.5 py-1 bg-stone-100 text-stone-600 rounded-full text-[11px]"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
                <button
                  onClick={() => {
                    setActiveChatUser(n);
                    setActiveTab('MESSAGES');
                  }}
                  className="w-full mt-3 py-2.5 bg-orange-50 text-orange-600 font-bold text-xs rounded-xl hover:bg-orange-500 hover:text-white transition"
                >
                  Siųsti žinutę
                </button>
              </div>
            ))}
          </div>
        )}

        {/* --- ŽINUTĖS --- */}
        {activeTab === 'MESSAGES' && (
          <div className="h-full flex flex-col bg-white">
            {!activeChatUser ? (
              <div className="p-4 space-y-2">
                <h2 className="font-black text-stone-800 text-lg mb-3">Pokalbiai su kaimynais</h2>
                {otherNeighbors.map((n) => (
                  <button
                    key={n.id}
                    onClick={() => setActiveChatUser(n)}
                    className="w-full p-3 flex items-center justify-between bg-stone-50 hover:bg-orange-50 rounded-2xl transition text-left"
                  >
                    <div className="flex items-center gap-3">
                      <img
                        src={n.avatar_url}
                        alt=""
                        className="w-11 h-11 rounded-full bg-orange-100"
                      />
                      <div>
                        <p className="font-bold text-sm text-stone-800">{n.full_name}</p>
                        <p className="text-xs text-stone-400">
                          Spausti norint susirašyti • {n.distance} m
                        </p>
                      </div>
                    </div>
                    <MessageSquare className="w-4 h-4 text-orange-500" />
                  </button>
                ))}
              </div>
            ) : (
              <>
                <div className="p-3 border-b flex items-center justify-between bg-orange-50/50">
                  <div className="flex items-center gap-2.5">
                    <button
                      onClick={() => setActiveChatUser(null)}
                      className="text-xs font-bold text-orange-600 px-2"
                    >
                      ← Atgal
                    </button>
                    <img
                      src={activeChatUser.avatar_url}
                      alt=""
                      className="w-8 h-8 rounded-full"
                    />
                    <span className="font-bold text-sm text-stone-800">
                      {activeChatUser.full_name}
                    </span>
                  </div>
                </div>
                <div className="flex-1 p-4 overflow-y-auto space-y-2.5">
                  {currentChatMessages.map((m) => {
                    const isMine = m.sender_id === session.user.id;
                    return (
                      <div
                        key={m.id}
                        className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}
                      >
                        <div
                          className={`max-w-[75%] px-4 py-2.5 rounded-2xl text-xs leading-relaxed ${
                            isMine
                              ? 'bg-orange-500 text-white rounded-br-none'
                              : 'bg-stone-100 text-stone-800 rounded-bl-none'
                          }`}
                        >
                          {m.content}
                        </div>
                      </div>
                    );
                  })}
                  <div ref={chatEndRef} />
                </div>
                <form onSubmit={handleSendMessage} className="p-3 border-t flex gap-2">
                  <input
                    type="text"
                    placeholder="Parašykite žinutę kaimynui..."
                    value={chatText}
                    onChange={(e) => setChatText(e.target.value)}
                    className="flex-1 px-4 py-2.5 bg-stone-100 rounded-full text-xs outline-none"
                  />
                  <button
                    type="submit"
                    className="p-2.5 bg-orange-500 text-white rounded-full"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </form>
              </>
            )}
          </div>
        )}

        {/* --- PROFILIS --- */}
        {activeTab === 'PROFILE' && (
          <div className="p-6 text-center space-y-4">
            <img
              src={profile.avatar_url}
              alt=""
              className="w-24 h-24 rounded-3xl mx-auto bg-orange-100 shadow-md"
            />
            <div>
              <h2 className="text-xl font-black text-stone-800">
                {profile.full_name}, {profile.age}
              </h2>
              <p className="text-xs text-stone-500 mt-1">{profile.bio}</p>
            </div>
            <div className="flex flex-wrap justify-center gap-1.5">
              {profile.interests?.map((tag) => (
                <span
                  key={tag}
                  className="px-3 py-1 bg-orange-50 text-orange-600 rounded-full text-xs font-medium"
                >
                  {tag}
                </span>
              ))}
            </div>
            <button
              onClick={handleDetectLocation}
              className="w-full py-3 bg-orange-50 text-orange-600 font-bold text-xs rounded-2xl hover:bg-orange-100 transition"
            >
              Atnaujinti GPS vietą
            </button>
            <button
              onClick={handleLogout}
              className="w-full py-3 bg-stone-100 text-stone-700 font-bold text-xs rounded-2xl flex items-center justify-center gap-2 hover:bg-stone-200 transition"
            >
              <LogOut className="w-4 h-4" />
              Atsijungti
            </button>
          </div>
        )}
      </main>

      {/* NAUJO SKELBIMO MODALAS */}
      {showNewPost && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-end sm:items-center justify-center p-4">
          <form
            onSubmit={handleCreatePost}
            className="w-full max-w-md bg-white rounded-3xl p-5 space-y-3 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-black text-stone-800 text-base">Naujas skelbimas</h3>
              <button
                type="button"
                onClick={() => setShowNewPost(false)}
                className="p-1 text-stone-400"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <select
              value={postCategory}
              onChange={(e) => setPostCategory(e.target.value)}
              className="w-full p-3 bg-stone-100 rounded-2xl text-xs outline-none"
            >
              {POST_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
            <input
              type="text"
              required
              placeholder="Pavadinimas (pvz., Padėsiu palaistyti augalus)"
              value={postTitle}
              onChange={(e) => setPostTitle(e.target.value)}
              className="w-full p-3 bg-stone-100 rounded-2xl text-xs outline-none"
            />
            <textarea
              rows={3}
              placeholder="Aprašymas kaimynams..."
              value={postContent}
              onChange={(e) => setPostContent(e.target.value)}
              className="w-full p-3 bg-stone-100 rounded-2xl text-xs outline-none"
            />
            <button
              type="submit"
              className="w-full py-3.5 bg-orange-500 text-white font-bold rounded-2xl text-xs shadow-md"
            >
              Paskelbti
            </button>
          </form>
        </div>
      )}

      {/* APATINĖ NAVIGACIJA */}
      <nav className="bg-white border-t border-stone-100 px-2 py-2 flex justify-around items-center z-20">
        {[
          { id: 'MAP', label: 'Žemėlapis' },
          { id: 'FEED', label: 'Skelbimai' },
          { id: 'COMMUNITY', label: 'Kaimynai' },
          { id: 'MESSAGES', label: 'Žinutės' },
          { id: 'PROFILE', label: 'Profilis' }
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
              activeTab === tab.id ? 'bg-orange-500 text-white' : 'text-stone-500'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </nav>
    </div>
  );
}