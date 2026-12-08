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
            <p className="text-sm text-stone