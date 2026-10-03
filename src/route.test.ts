import { describe, it, expect } from 'vitest';
import {
  LIST_HASH,
  hashFor,
  parseHash,
  parseTrailIdFromHash,
  trailHashFor,
} from './route';

describe('route helpers', () => {
  it('parses a trail id from a trail hash', () => {
    expect(parseTrailIdFromHash('#/trail/mt-eden-summit')).toBe('mt-eden-summit');
  });

  it('decodes percent-encoded ids', () => {
    expect(parseTrailIdFromHash('#/trail/te%20wha%20pathway')).toBe('te wha pathway');
  });

  it('ignores trailing slashes and query strings', () => {
    expect(parseTrailIdFromHash('#/trail/mt-eden-summit/')).toBe('mt-eden-summit');
    expect(parseTrailIdFromHash('#/trail/mt-eden-summit?x=1')).toBe('mt-eden-summit');
  });

  it('returns null for non-trail hashes', () => {
    expect(parseTrailIdFromHash('')).toBeNull();
    expect(parseTrailIdFromHash('#/')).toBeNull();
    expect(parseTrailIdFromHash('#/route-audit')).toBeNull();
  });

  it('returns null for malformed percent-encoding', () => {
    expect(parseTrailIdFromHash('#/trail/%zz')).toBeNull();
  });

  it('builds a trail hash with percent-encoding', () => {
    expect(trailHashFor('mt-eden-summit')).toBe('#/trail/mt-eden-summit');
    expect(trailHashFor('te wha pathway')).toBe('#/trail/te%20wha%20pathway');
  });

  it('exposes the list-view hash', () => {
    expect(LIST_HASH).toBe('#/');
  });
});

describe('parseHash', () => {
  it('parses the default list state', () => {
    expect(parseHash('#/')).toEqual({ trailId: null, familyBiking: false, query: '' });
  });

  it('parses a selected trail without filters', () => {
    expect(parseHash('#/trail/mt-eden-summit')).toEqual({
      trailId: 'mt-eden-summit',
      familyBiking: false,
      query: '',
    });
  });

  it('parses the family-biking filter and search query', () => {
    expect(parseHash('#/?family=1&q=coastal')).toEqual({
      trailId: null,
      familyBiking: true,
      query: 'coastal',
    });
  });

  it('parses filters alongside a selected trail', () => {
    expect(parseHash('#/trail/mt-eden-summit?family=1&q=te+wha')).toEqual({
      trailId: 'mt-eden-summit',
      familyBiking: true,
      query: 'te wha',
    });
  });

  it('decodes special characters in the query', () => {
    expect(parseHash('#/?q=C%2B%2B%26%3F')).toEqual({
      trailId: null,
      familyBiking: false,
      query: 'C++&?',
    });
  });

  it('treats unknown or malformed params leniently', () => {
    expect(parseHash('#/?family=2&q=')).toEqual({
      trailId: null,
      familyBiking: false,
      query: '',
    });
  });
});

describe('hashFor', () => {
  const list = { trailId: null, familyBiking: false, query: '' };

  it('builds the bare list hash for defaults', () => {
    expect(hashFor(list)).toBe('#/');
  });

  it('builds a trail hash', () => {
    expect(hashFor({ ...list, trailId: 'te wha pathway' })).toBe('#/trail/te%20wha%20pathway');
  });

  it('appends family and query params, percent-encoding the query', () => {
    expect(hashFor({ ...list, familyBiking: true, query: 'C++ & co' })).toBe('#/?family=1&q=C%2B%2B+%26+co');
  });

  it('omits defaults and only includes what is set', () => {
    expect(hashFor({ ...list, query: 'beach' })).toBe('#/?q=beach');
    expect(hashFor({ ...list, familyBiking: true })).toBe('#/?family=1');
  });

  it('round-trips through parseHash', () => {
    const state = { trailId: 'mt-eden-summit', familyBiking: true, query: 'te wha + more' };
    expect(parseHash(hashFor(state))).toEqual(state);
  });

  it('preserves discovery filters and ignores invalid values', () => {
    expect(parseHash('#/trail/mt-eden-summit?maxDuration=90&difficulty=Moderate&sort=distance')).toEqual({
      trailId: 'mt-eden-summit', familyBiking: false, query: '', maxDuration: 90, difficulty: 'Moderate', sort: 'distance',
    });
    expect(hashFor({ ...list, maxDuration: 60, difficulty: 'Easy', sort: 'name' })).toBe('#/?maxDuration=60&difficulty=Easy&sort=name');
    expect(parseHash('#/?maxDuration=91&difficulty=extreme&sort=nearby')).toEqual(list);
    expect(hashFor({ ...list, maxDuration: 'all', difficulty: 'all', sort: 'default' })).toBe('#/');
  });
});
