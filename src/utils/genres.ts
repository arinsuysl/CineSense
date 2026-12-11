const translations: Record<string, string> = {
  Action: 'Aksiyon', Adventure: 'Macera', Animation: 'Animasyon', Children: 'Çocuk', Comedy: 'Komedi', Crime: 'Suç', Documentary: 'Belgesel', Drama: 'Dram', Fantasy: 'Fantastik', 'Film-Noir': 'Kara Film', Horror: 'Korku', Musical: 'Müzikal', Mystery: 'Gizem', Romance: 'Romantik', 'Sci-Fi': 'Bilim Kurgu', Thriller: 'Gerilim', War: 'Savaş', Western: 'Western', 'TV Movie': 'TV Filmi', 'Science Fiction': 'Bilim Kurgu', History: 'Tarih', Music: 'Müzik', Family: 'Aile', Foreign: 'Yabancı', 'No genres listed': 'Tür belirtilmemiş',
};

export function translateGenre(genre: string) { return translations[genre.trim()] ?? genre.trim(); }
export function translateGenres(genres: string[] | null | undefined) { return (genres ?? []).map(translateGenre).filter(Boolean); }
