import { comentarioDeEncuesta, estrellasDeEncuesta } from './encuesta-de-viaje';

describe('estrellasDeEncuesta', () => {
  it('todo bien son cinco estrellas', () => {
    expect(estrellasDeEncuesta('bien', 'bien')).toBe(5);
  });

  it('una respuesta mala baja a dos, en cualquiera de las dos preguntas', () => {
    expect(estrellasDeEncuesta('mal', 'bien')).toBe(2);
    expect(estrellasDeEncuesta('bien', 'mal')).toBe(2);
  });

  it('las dos malas son una estrella', () => {
    expect(estrellasDeEncuesta('mal', 'mal')).toBe(1);
  });
});

describe('comentarioDeEncuesta', () => {
  it('resume las respuestas y agrega lo que escribio el chofer', () => {
    expect(comentarioDeEncuesta('mal', 'bien', '  Llego sin zapatos ')).toBe(
      'Vestimenta: mal. Trato al chofer: bien. Llego sin zapatos',
    );
  });

  it('sin comentario deja solo las respuestas', () => {
    expect(comentarioDeEncuesta('bien', 'bien', '   ')).toBe(
      'Vestimenta: bien. Trato al chofer: bien.',
    );
  });
});
