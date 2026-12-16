import {describe, expect, it} from 'vitest';
import {z} from 'zod';
import {toFormikValidate, toFormikValidationSchema} from './formikZod';

const schema = z.object({
  name: z.string().min(1),
  email: z.email('Bitte gültige E-Mail-Adresse eingeben'),
});

describe('formikZod', () => {
  it('uses a German message for empty required fields', async () => {
    expect(await toFormikValidate(schema)({name: '', email: 'x'})).toEqual({
      name: 'Pflichtfeld',
      email: 'Bitte gültige E-Mail-Adresse eingeben',
    });
    await expect(
      toFormikValidationSchema(schema).validate({email: 'a@b.de'}),
    ).rejects.toMatchObject({inner: [{path: 'name', message: 'Pflichtfeld'}]});
  });
});
