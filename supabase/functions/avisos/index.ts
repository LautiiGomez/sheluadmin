// Edge Function `avisos`: resumen diario y recordatorios por Telegram.
//
// Se invoca desde Cron:
//   - modo=recordatorios cada 15 minutos
//   - modo=resumen todos los días a las 08:00 de Mendoza
//
// Secretos de la función:
//   - TELEGRAM_BOT_TOKEN: token del bot de BotFather.
//   - AVISOS_SECRET: secreto compartido con el cron (header x-aviso-secret).
// Supabase entrega SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY automáticamente.
//
// Todo el envío pasa por `enviarTelegram`, así se puede cambiar de canal
// sin tocar el resto del panel.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const ZONA = 'America/Argentina/Mendoza';
const TELEGRAM_API = 'https://api.telegram.org';

type Tarea = {
  id: string;
  titulo: string;
  area: string;
  estado: string;
  responsables: string[] | null;
  inicio: string | null;
  fin: string | null;
  proximo_seguimiento: string | null;
  avisada: boolean;
};

type Prospecto = {
  id: string;
  nombre: string;
  contacto: string | null;
  proximo_seguimiento: string | null;
  responsable: string | null;
};

type AvisoConfig = {
  usuario_id: string;
  telegram_chat_id: string;
  activo: boolean;
};

function respuesta(cuerpo: unknown, estado = 200): Response {
  return new Response(JSON.stringify(cuerpo), {
    status: estado,
    headers: { 'Content-Type': 'application/json' }
  });
}

function mensajeError(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  if (error && typeof error === 'object' && 'message' in error) {
    return String((error as { message: unknown }).message);
  }
  return String(error || 'Error desconocido.');
}

function fechaValida(iso: string | null | undefined): Date | null {
  if (!iso) {
    return null;
  }
  const fecha = new Date(iso);
  return Number.isNaN(fecha.getTime()) ? null : fecha;
}

function fechaMendoza(fecha: Date): string {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: ZONA,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(fecha);

  const datos: Record<string, string> = {};
  partes.forEach(function (parte) {
    if (parte.type !== 'literal') {
      datos[parte.type] = parte.value;
    }
  });
  return datos.year + '-' + datos.month + '-' + datos.day;
}

function horaMendoza(iso: string | null): string {
  const fecha = fechaValida(iso);
  if (!fecha) {
    return '';
  }
  return new Intl.DateTimeFormat('es-AR', {
    timeZone: ZONA,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  }).format(fecha);
}

function fechaCortaMendoza(iso: string | null): string {
  const fecha = fechaValida(iso);
  if (!fecha) {
    return '';
  }
  return new Intl.DateTimeFormat('es-AR', {
    timeZone: ZONA,
    day: '2-digit',
    month: '2-digit'
  }).format(fecha);
}

function fechaLargaMendoza(fecha: Date): string {
  return new Intl.DateTimeFormat('es-AR', {
    timeZone: ZONA,
    weekday: 'long',
    day: 'numeric',
    month: 'long'
  }).format(fecha);
}

function rangoHorario(tarea: Tarea): string {
  if (tarea.inicio && tarea.fin) {
    return horaMendoza(tarea.inicio) + '–' + horaMendoza(tarea.fin);
  }
  if (tarea.inicio) {
    return horaMendoza(tarea.inicio);
  }
  return 'Sin horario';
}

function escapar(texto: string | null | undefined): string {
  return String(texto || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function esVencida(tarea: Tarea, ahora: number): boolean {
  const fin = fechaValida(tarea.fin);
  return !!fin && fin.getTime() < ahora;
}

function partirTexto(texto: string): string[] {
  const limite = 3900;
  if (texto.length <= limite) {
    return [texto];
  }

  const lineas = texto.split('\n');
  const partes: string[] = [];
  let actual = '';

  lineas.forEach(function (linea) {
    const candidato = actual ? actual + '\n' + linea : linea;
    if (candidato.length > limite && actual) {
      partes.push(actual);
      actual = linea;
    } else {
      actual = candidato;
    }
  });

  if (actual) {
    partes.push(actual);
  }
  return partes;
}

async function enviarTelegram(chatId: string, texto: string): Promise<void> {
  const token = Deno.env.get('TELEGRAM_BOT_TOKEN');
  if (!token) {
    throw new Error('Falta configurar TELEGRAM_BOT_TOKEN.');
  }

  const partes = partirTexto(texto);
  for (const parte of partes) {
    const respuestaTelegram = await fetch(
      TELEGRAM_API + '/bot' + token + '/sendMessage',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text: parte,
          parse_mode: 'HTML',
          disable_web_page_preview: true
        })
      }
    );

    if (!respuestaTelegram.ok) {
      let detalle = 'Telegram respondió ' + respuestaTelegram.status + '.';
      try {
        const cuerpo = await respuestaTelegram.json();
        if (cuerpo && cuerpo.description) {
          detalle += ' ' + cuerpo.description;
        }
      } catch (_error) {
        // Sin detalle adicional.
      }
      throw new Error(detalle);
    }
  }
}

function construirResumen(
  usuarioId: string,
  tareas: Tarea[],
  prospectos: Prospecto[],
  ahora: number
): string {
  const hoy = fechaMendoza(new Date(ahora));
  const mias = tareas.filter(function (tarea) {
    return Array.isArray(tarea.responsables) &&
      tarea.responsables.indexOf(usuarioId) !== -1;
  });

  const deHoy = mias.filter(function (tarea) {
    const inicio = fechaValida(tarea.inicio);
    return !!inicio && fechaMendoza(inicio) === hoy && !esVencida(tarea, ahora);
  }).sort(function (a, b) {
    return (fechaValida(a.inicio)?.getTime() || 0) -
      (fechaValida(b.inicio)?.getTime() || 0);
  });

  const vencidas = mias.filter(function (tarea) {
    return esVencida(tarea, ahora);
  }).sort(function (a, b) {
    return (fechaValida(a.fin)?.getTime() || 0) -
      (fechaValida(b.fin)?.getTime() || 0);
  });

  const yaListadas = new Set<string>();
  deHoy.forEach(function (tarea) { yaListadas.add(tarea.id); });
  vencidas.forEach(function (tarea) { yaListadas.add(tarea.id); });

  const seguimientos = mias.filter(function (tarea) {
    return tarea.proximo_seguimiento === hoy && !yaListadas.has(tarea.id);
  }).sort(function (a, b) {
    const inicioA = fechaValida(a.inicio)?.getTime() || Infinity;
    const inicioB = fechaValida(b.inicio)?.getTime() || Infinity;
    if (inicioA !== inicioB) {
      return inicioA - inicioB;
    }
    return String(a.titulo).localeCompare(String(b.titulo), 'es');
  });

  const prospectosHoy = prospectos.filter(function (prospecto) {
    return prospecto.responsable === usuarioId &&
      prospecto.proximo_seguimiento === hoy;
  }).sort(function (a, b) {
    return String(a.nombre).localeCompare(String(b.nombre), 'es');
  });

  const lineas: string[] = [];
  lineas.push('📅 <b>Resumen de hoy</b>');
  lineas.push(escapar(fechaLargaMendoza(new Date(ahora))));
  lineas.push('');

  if (deHoy.length) {
    lineas.push('<b>Hoy</b>');
    deHoy.forEach(function (tarea) {
      lineas.push('• ' + rangoHorario(tarea) + ' · <b>' + escapar(tarea.titulo) +
        '</b> (' + escapar(tarea.area) + ')');
    });
    lineas.push('');
  }

  if (vencidas.length) {
    lineas.push('<b>Vencidas</b>');
    vencidas.forEach(function (tarea) {
      lineas.push('• Venció ' + fechaCortaMendoza(tarea.fin) + ' ' +
        horaMendoza(tarea.fin) + ' · <b>' + escapar(tarea.titulo) +
        '</b> (' + escapar(tarea.area) + ')');
    });
    lineas.push('');
  }

  if (seguimientos.length || prospectosHoy.length) {
    lineas.push('<b>Seguimientos</b>');
    seguimientos.forEach(function (tarea) {
      lineas.push('• ' + rangoHorario(tarea) + ' · <b>' + escapar(tarea.titulo) +
        '</b> (' + escapar(tarea.area) + ')');
    });
    prospectosHoy.forEach(function (prospecto) {
      lineas.push('• <b>' + escapar(prospecto.nombre) + '</b> · Prospecto' +
        (prospecto.contacto ? ' · ' + escapar(prospecto.contacto) : ''));
    });
    lineas.push('');
  }

  if (!deHoy.length && !vencidas.length && !seguimientos.length && !prospectosHoy.length) {
    lineas.push('No tenés tareas ni seguimientos para hoy.');
  }

  return lineas.join('\n').trim();
}

function construirRecordatorio(tarea: Tarea): string {
  return [
    '⏰ <b>En menos de 1 hora</b>',
    '<b>' + escapar(tarea.titulo) + '</b>',
    'Vence a las ' + horaMendoza(tarea.fin) + ' · ' + escapar(tarea.area)
  ].join('\n');
}

function configsValidas(filas: AvisoConfig[] | null): AvisoConfig[] {
  return (filas || []).filter(function (fila) {
    return !!fila && fila.activo &&
      typeof fila.telegram_chat_id === 'string' &&
      fila.telegram_chat_id.trim() !== '';
  }).map(function (fila) {
    return {
      usuario_id: fila.usuario_id,
      telegram_chat_id: fila.telegram_chat_id.trim(),
      activo: true
    };
  });
}

function secretosIguales(a: string, b: string): boolean {
  if (a.length !== b.length) {
    return false;
  }
  let diferencia = 0;
  for (let i = 0; i < a.length; i += 1) {
    diferencia |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diferencia === 0;
}

async function enviarResumenes(
  configs: AvisoConfig[],
  tareas: Tarea[],
  prospectos: Prospecto[]
): Promise<{ enviados: number; errores: string[] }> {
  const ahora = Date.now();
  let enviados = 0;
  const errores: string[] = [];

  for (const config of configs) {
    try {
      await enviarTelegram(
        config.telegram_chat_id,
        construirResumen(config.usuario_id, tareas, prospectos, ahora)
      );
      enviados += 1;
    } catch (error) {
      errores.push('Resumen de ' + config.usuario_id + ': ' + mensajeError(error));
    }
  }

  return { enviados, errores };
}

async function enviarRecordatorios(
  supabase: ReturnType<typeof createClient>,
  configs: AvisoConfig[],
  tareas: Tarea[]
): Promise<{ enviados: number; errores: string[] }> {
  const chats = new Map<string, string>();
  configs.forEach(function (config) {
    chats.set(config.usuario_id, config.telegram_chat_id);
  });

  let enviados = 0;
  const errores: string[] = [];

  for (const tarea of tareas) {
    const responsables = Array.from(new Set(tarea.responsables || []))
      .filter(function (id) { return chats.has(id); });

    if (!responsables.length) {
      continue;
    }

    const texto = construirRecordatorio(tarea);
    let alguno = false;

    for (const usuarioId of responsables) {
      try {
        await enviarTelegram(chats.get(usuarioId) as string, texto);
        alguno = true;
        enviados += 1;
      } catch (error) {
        errores.push('Tarea ' + tarea.id + ': ' + mensajeError(error));
      }
    }

    if (alguno) {
      const actualizacion = await supabase.from('tareas')
        .update({ avisada: true })
        .eq('id', tarea.id);
      if (actualizacion.error) {
        errores.push('No se pudo marcar la tarea ' + tarea.id + ': ' +
          actualizacion.error.message);
      }
    }
  }

  return { enviados, errores };
}

function claveDeServicio(): string | null {
  const directa = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (directa) {
    return directa;
  }

  const json = Deno.env.get('SUPABASE_SECRET_KEYS');
  if (json) {
    try {
      const claves = JSON.parse(json);
      if (claves && typeof claves.default === 'string' && claves.default) {
        return claves.default;
      }
    } catch (_error) {
      // JSON inválido: se informa más abajo.
    }
  }
  return null;
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method !== 'POST') {
    return respuesta({ error: 'Método no permitido.' }, 405);
  }

  const secretoEsperado = Deno.env.get('AVISOS_SECRET');
  if (!secretoEsperado) {
    return respuesta({ error: 'Falta configurar AVISOS_SECRET.' }, 500);
  }

  const secreto = req.headers.get('x-aviso-secret') || '';
  if (!secretosIguales(secreto, secretoEsperado)) {
    return respuesta({ error: 'No autorizado.' }, 401);
  }

  if (!Deno.env.get('TELEGRAM_BOT_TOKEN')) {
    return respuesta({ error: 'Falta configurar TELEGRAM_BOT_TOKEN.' }, 500);
  }

  const url = new URL(req.url);
  let modo = url.searchParams.get('modo') || '';

  if (!modo) {
    try {
      const cuerpo = await req.json();
      modo = cuerpo && cuerpo.modo ? String(cuerpo.modo) : '';
    } catch (_error) {
      // Sin cuerpo JSON.
    }
  }
  if (!modo) {
    modo = 'recordatorios';
  }
  if (modo !== 'resumen' && modo !== 'recordatorios') {
    return respuesta({ error: 'Modo inválido.' }, 400);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = claveDeServicio();
  if (!supabaseUrl || !serviceKey) {
    return respuesta({ error: 'Faltan las credenciales internas de Supabase.' }, 500);
  }

  const supabase = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false }
  });

  try {
    if (modo === 'resumen') {
      const hoy = fechaMendoza(new Date());
      const resultados = await Promise.all([
        supabase.from('avisos_config')
          .select('usuario_id, telegram_chat_id, activo')
          .eq('activo', true),
        supabase.from('tareas')
          .select('id, titulo, area, estado, responsables, inicio, fin, proximo_seguimiento, avisada')
          .neq('estado', 'hecho'),
        supabase.from('prospectos')
          .select('id, nombre, contacto, proximo_seguimiento, responsable')
          .eq('proximo_seguimiento', hoy)
          .not('responsable', 'is', null)
      ]);

      const configsResultado = resultados[0];
      const tareasResultado = resultados[1];
      const prospectosResultado = resultados[2];

      if (configsResultado.error) {
        throw configsResultado.error;
      }
      if (tareasResultado.error) {
        throw tareasResultado.error;
      }
      if (prospectosResultado.error) {
        throw prospectosResultado.error;
      }

      const envio = await enviarResumenes(
        configsValidas(configsResultado.data as AvisoConfig[] | null),
        (tareasResultado.data || []) as Tarea[],
        (prospectosResultado.data || []) as Prospecto[]
      );

      return respuesta({
        ok: true,
        modo,
        enviados: envio.enviados,
        errores: envio.errores
      });
    }

    const ahora = new Date();
    const limite = new Date(ahora.getTime() + 60 * 60 * 1000);

    const resultados = await Promise.all([
      supabase.from('avisos_config')
        .select('usuario_id, telegram_chat_id, activo')
        .eq('activo', true),
      supabase.from('tareas')
        .select('id, titulo, area, estado, responsables, inicio, fin, proximo_seguimiento, avisada')
        .eq('avisada', false)
        .neq('estado', 'hecho')
        .not('fin', 'is', null)
        .gt('fin', ahora.toISOString())
        .lte('fin', limite.toISOString())
        .order('fin', { ascending: true })
    ]);

    const configsResultado = resultados[0];
    const tareasResultado = resultados[1];

    if (configsResultado.error) {
      throw configsResultado.error;
    }
    if (tareasResultado.error) {
      throw tareasResultado.error;
    }

    const envio = await enviarRecordatorios(
      supabase,
      configsValidas(configsResultado.data as AvisoConfig[] | null),
      (tareasResultado.data || []) as Tarea[]
    );

    return respuesta({
      ok: true,
      modo,
      enviados: envio.enviados,
      errores: envio.errores
    });
  } catch (error) {
    console.error('Error en la función avisos:', error);
    return respuesta({ error: mensajeError(error) }, 500);
  }
});
