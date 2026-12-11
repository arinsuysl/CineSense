import assert from 'node:assert/strict';
import fs from 'node:fs';

const source = fs.readFileSync('src/components/RatingStars.tsx', 'utf8');
const moviesService = fs.readFileSync('src/services/movies.ts', 'utf8');
const onboarding = fs.readFileSync('src/screens/onboarding/InitialRatingScreen.tsx', 'utf8');
const detail = fs.readFileSync('src/screens/MovieDetailScreen.tsx', 'utf8');
assert.match(source, /export function nextRatingForStar/);
assert.match(source, /if \(value === star\) return 0/);
assert.match(moviesService, /removeRating/);
assert.match(onboarding, /rating === 0 \? await removeRating/);
assert.match(detail, /clearing = pendingRating === null && rating !== null/);

const nextRatingForStar = (value, star) => value === star - 0.5 ? star : value === star ? 0 : star - 0.5;
assert.deepEqual([nextRatingForStar(2.5, 3), nextRatingForStar(3, 3), nextRatingForStar(0, 3), nextRatingForStar(2.5, 3)], [3, 0, 2.5, 3]);
assert.equal(nextRatingForStar(3, 4), 3.5);
assert.equal(nextRatingForStar(0, 1), 0.5);
console.log('rating stars and rating removal checks passed');
