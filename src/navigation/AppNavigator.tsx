import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BottomNavigation } from '../components/BottomNavigation';
import { CineDNAScreen } from '../screens/CineDNAScreen';
import { ExploreScreen } from '../screens/ExploreScreen';
import { HomeScreen } from '../screens/HomeScreen';
import { MovieDetailScreen } from '../screens/MovieDetailScreen';
import { MyListScreen } from '../screens/MyListScreen';
import { Movie } from '../services/movies';
import { TabKey } from '../types/navigation';
import { colors } from '../theme';
import { AccountDeletionResult, SessionChangeResult } from '../services/session';

export function AppNavigator({ onStartNewSession, onDeleteAccount }: { onStartNewSession: () => Promise<SessionChangeResult>; onDeleteAccount: () => Promise<AccountDeletionResult> }) {
  const [tab, setTab] = useState<TabKey>('home');
  const [detailMovie, setDetailMovie] = useState<Movie | null>(null);
  const [detailOrigin, setDetailOrigin] = useState<TabKey>('home');
  const [myListStatus, setMyListStatus] = useState<'watchlist' | 'watched'>('watched');
  const [homeSelectedMovie, setHomeSelectedMovie] = useState<Movie | null>(null);

  function openHomeMovie(movie: Movie) {
    setHomeSelectedMovie(movie);
    setDetailOrigin('home');
    setDetailMovie(movie);
  }

  function openOtherMovie(movie: Movie) {
    setDetailOrigin(tab);
    setDetailMovie(movie);
  }

  const tabContent = tab === 'home'
    ? <HomeScreen onSelect={openHomeMovie} onCurrentMovieChange={setHomeSelectedMovie} selectedMovie={homeSelectedMovie} onStartNewSession={onStartNewSession} onDeleteAccount={onDeleteAccount} />
    : tab === 'explore'
      ? <ExploreScreen onSelect={openOtherMovie} />
      : tab === 'dna'
        ? <CineDNAScreen onExplore={() => setTab('explore')} />
        : <MyListScreen onSelect={openOtherMovie} initialStatus={myListStatus} onStatusChange={setMyListStatus} />;

  // Keep the active tab mounted behind the detail screen. This preserves
  // Explore's query, pages, FlatList offset and search results on back.
  return <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}><View style={{ flex: 1 }}>
    <View style={[styles.tabContent, detailMovie && styles.hiddenTab]}>{tabContent}</View>
    {detailMovie ? <View style={styles.detailOverlay}><MovieDetailScreen movie={detailMovie} onBack={() => { setDetailMovie(null); setTab(detailOrigin); }} /></View> : <BottomNavigation active={tab} onChange={setTab} />}
  </View></SafeAreaView>;
}

const styles = StyleSheet.create({
  tabContent: { flex: 1 },
  hiddenTab: { display: 'none' },
  detailOverlay: { ...StyleSheet.absoluteFill, backgroundColor: colors.background },
});
