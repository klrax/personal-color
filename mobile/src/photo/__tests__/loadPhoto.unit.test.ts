// D10: the focal length read from a picked photo's EXIF. The picker, file system and decoder are replaced.
import * as ImagePicker from 'expo-image-picker';
import { exifFocal35, pickPhoto } from '../loadPhoto';

jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn(), UIImagePickerPreferredAssetRepresentationMode: { Compatible: 'compatible' } }));
jest.mock('expo-file-system', () => ({ File: class {} }));
jest.mock('../../pipeline/decode', () => ({ decodePhoto: jest.fn() }));

describe('exifFocal35', () => {
  test('iOS nests it under {Exif}, Android has it at the top', () => {
    expect(exifFocal35({ '{Exif}': { FocalLenIn35mmFilm: 30 } })).toBe(30);
    expect(exifFocal35({ FocalLenIn35mmFilm: 26 })).toBe(26);
  });

  test('the top-level value wins over the nested one', () => {
    expect(exifFocal35({ FocalLenIn35mmFilm: 26, '{Exif}': { FocalLenIn35mmFilm: 30 } })).toBe(26);
  });

  test('a number written as text is read', () => {
    expect(exifFocal35({ '{Exif}': { FocalLenIn35mmFilm: '30' } })).toBe(30);
  });

  test.each([
    ['missing', {}],
    ['null EXIF', null],
    ['undefined EXIF', undefined],
    ['zero', { FocalLenIn35mmFilm: 0 }],
    ['negative', { FocalLenIn35mmFilm: -5 }],
    ['not a number', { FocalLenIn35mmFilm: 'wide' }],
    ['empty text', { FocalLenIn35mmFilm: '' }],
    ['null value', { '{Exif}': { FocalLenIn35mmFilm: null } }],
    ['nested block missing the field', { '{Exif}': {} }],
  ])('%s gives null (the app then uses the fallback)', (_, exif) => {
    expect(exifFocal35(exif as Record<string, unknown> | null | undefined)).toBeNull();
  });
});

test('a picked photo carries its focal length with the camera flag', async () => {
  const launch = ImagePicker.launchImageLibraryAsync as jest.Mock;
  launch.mockResolvedValueOnce({ canceled: false, assets: [{ uri: 'file:///c.jpg', exif: { '{TIFF}': { Make: 'Apple' }, '{Exif}': { FocalLenIn35mmFilm: 30 } } }] });
  expect(await pickPhoto()).toEqual({ canceled: false, uri: 'file:///c.jpg', cameraPhoto: true, focal35: 30 });
});
