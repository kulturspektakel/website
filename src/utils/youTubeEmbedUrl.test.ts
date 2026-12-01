import {describe, expect, it} from 'vitest';
import {youTubeEmbedUrl} from './youTubeEmbedUrl';

describe('youTubeEmbedUrl', () => {
  it('rewrites share and watch URLs to the embed URL', () => {
    expect(
      youTubeEmbedUrl('https://youtu.be/QbjxQKo3Sk4?si=ND0bD2FvZppYyhAZ'),
    ).toBe('https://www.youtube.com/embed/QbjxQKo3Sk4');
    expect(
      youTubeEmbedUrl('https://www.youtube.com/watch?v=QbjxQKo3Sk4&t=42s'),
    ).toBe('https://www.youtube.com/embed/QbjxQKo3Sk4?start=42');
  });

  it('leaves embed and non-YouTube URLs untouched', () => {
    const embed = 'https://www.youtube.com/embed/QbjxQKo3Sk4';
    expect(youTubeEmbedUrl(embed)).toBe(embed);
    const vimeo = 'https://player.vimeo.com/video/123';
    expect(youTubeEmbedUrl(vimeo)).toBe(vimeo);
  });
});
