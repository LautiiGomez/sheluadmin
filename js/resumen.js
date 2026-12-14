// Resumen: planificadas, hechas, vencidas y horas por persona y semana.
(function (global) {
  'use strict';

  var Panel = global.Panel = global.Panel || {};

  var COLOR_SIN_PERFIL = '#5b6470';

  var iniciado = false;
  var semanaInicio = null;
  var ultimoEstado = null;
  var mensaje;
  var cuerpo;
  var etiquetaSemana;
  var botonAnterior;
  var botonSiguiente;

  var MESES = [
    'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
    'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'
  ];
  function dosDigitos(numero) {
    return (numero < 10 ? '0' : '') + numero;
  }

  function fechaLocal(fecha) {
    return fecha.getFullYear() + '-' + dosDigitos(fecha.getMonth() + 1) + '-' +
      dosDigitos(fecha.getDate());
  }

  function lunesDe(fecha) {
    var valor = new Date(fecha.getFullYear(), fecha.getMonth(), fecha.getDate(), 12);
    var dia = (valor.getDay() + 6) % 7;
    valor.setDate(valor.getDate() - dia);
    return valor;
  }

  function sumarDias(fecha, dias) {
    var valor = new Date(fecha.getTime());
    valor.setDate(valor.getDate() + dias);
    return valor;
  }

  function duracionMinutos(tarea) {
    if (!tarea.inicio || !tarea.fin) {
      return 0;
    }
    var inicio = new Date(tarea.inicio);
    var fin = new Date(tarea.fin);
    if (isNaN(inicio.getTime()) || isNaN(fin.getTime())) {
      return 0;
    }
    return Math.max(0, Math.round((fin.getTime() - inicio.getTime()) / 60000));
  }

  function formatearHoras(minutos) {
    if (!minutos) {
      return '0';
    }
    return (minutos / 60).toLocaleString('es-AR', {
      maximumFractionDigits: 2
    });
  }

  function mostrar(texto) {
    mensaje.textContent = texto;
    mensaje.hidden = false;
  }

  function limpiarMensaje() {
    mensaje.textContent = '';
    mensaje.hidden = true;
  }

  function pintarSemana() {
    var fin = sumarDias(semanaInicio, 6);
    var texto;

    if (semanaInicio.getFullYear() !== fin.getFullYear()) {
      texto = semanaInicio.getDate() + ' de ' + MESES[semanaInicio.getMonth()] + ' de ' +
        semanaInicio.getFullYear() + ' – ' + fin.getDate() + ' de ' +
        MESES[fin.getMonth()] + ' de ' + fin.getFullYear();
    } else if (semanaInicio.getMonth() !== fin.getMonth()) {
      texto = semanaInicio.getDate() + ' de ' + MESES[semanaInicio.getMonth()] + ' – ' +
        fin.getDate() + ' de ' + MESES[fin.getMonth()] + ' de ' + fin.getFullYear();
    } else {
      texto = semanaInicio.getDate() + ' – ' + fin.getDate() + ' de ' +
        MESES[semanaInicio.getMonth()] + ' de ' + fin.getFullYear();
    }

    etiquetaSemana.textContent = texto;
  }

  function crearCelda(texto, clase, etiqueta) {
    var celda = document.createElement('td');
    celda.className = clase;
    celda.textContent = texto;
    if (etiqueta) {
      celda.setAttribute('data-etiqueta', etiqueta);
    }
    return celda;
  }

  function crearFila(fila) {
    var tr = document.createElement('tr');

    var persona = document.createElement('td');
    var contenido = document.createElement('span');
    contenido.className = 'resumen__persona';

    var color = document.createElement('span');
    color.className = 'resumen__color';
    color.style.backgroundColor = fila.perfil.color || COLOR_SIN_PERFIL;
    color.setAttribute('aria-hidden', 'true');

    var nombre = document.createElement('span');
    nombre.textContent = fila.perfil.nombre;

    contenido.appendChild(color);
    contenido.appendChild(nombre);
    persona.appendChild(contenido);

    var planificadas = crearCelda(String(fila.planificadas),
      'resumen__numero' + (fila.planificadas ? '' : ' resumen__numero--cero'),
      'Planificadas');
    var hechas = crearCelda(String(fila.hechas),
      'resumen__numero' + (fila.hechas ? '' : ' resumen__numero--cero'), 'Hechas');
    var vencidas = crearCelda(String(fila.vencidas),
      fila.vencidas ? 'resumen__vencidas' : 'resumen__numero resumen__vencidas--cero',
      'Vencidas');
    var horas = crearCelda(formatearHoras(fila.minutos),
      'resumen__numero' + (fila.minutos ? '' : ' resumen__numero--cero'), 'Horas');

    tr.appendChild(persona);
    tr.appendChild(planificadas);
    tr.appendChild(hechas);
    tr.appendChild(vencidas);
    tr.appendChild(horas);
    return tr;
  }

  function render(datos) {
    if (!cuerpo) {
      return;
    }

    ultimoEstado = datos;
    pintarSemana();
    cuerpo.innerHTML = '';

    if (datos.error) {
      mostrar(datos.error);
      return;
    }
    limpiarMensaje();

    var perfiles = Panel.tareas.perfilesOrdenados();
    if (!perfiles.length) {
      var vacio = document.createElement('tr');
      var celda = document.createElement('td');
      celda.colSpan = 5;
      celda.className = 'resumen__vacio';
      celda.textContent = 'Todavía no hay perfiles. Guardá el tuyo en Mi perfil.';
      vacio.appendChild(celda);
      cuerpo.appendChild(vacio);
      return;
    }

    var filas = {};
    var ordenadas = perfiles.map(function (perfil) {
      var fila = {
        perfil: perfil,
        planificadas: 0,
        hechas: 0,
        vencidas: 0,
        minutos: 0
      };
      filas[perfil.id] = fila;
      return fila;
    });

    var desde = fechaLocal(semanaInicio);
    var hasta = fechaLocal(sumarDias(semanaInicio, 6));

    (datos.tareas || []).forEach(function (tarea) {
      if (!tarea.inicio) {
        return;
      }
      var fecha = Panel.tareas.fechaLocal(tarea.inicio);
      if (!fecha || fecha < desde || fecha > hasta) {
        return;
      }

      var hecha = tarea.estado === 'hecho';
      var vencida = Panel.tareas.esVencida(tarea);
      var minutos = duracionMinutos(tarea);
      var vistos = {};

      (tarea.responsables || []).forEach(function (id) {
        if (vistos[id]) {
          return;
        }
        vistos[id] = true;

        var fila = filas[id];
        if (!fila) {
          return;
        }
        fila.planificadas += 1;
        if (hecha) {
          fila.hechas += 1;
        }
        if (vencida) {
          fila.vencidas += 1;
        }
        fila.minutos += minutos;
      });
    });

    ordenadas.forEach(function (fila) {
      cuerpo.appendChild(crearFila(fila));
    });
  }

  function moverSemana(dias) {
    semanaInicio = sumarDias(semanaInicio, dias);
    if (ultimoEstado) {
      render(ultimoEstado);
    } else {
      pintarSemana();
    }
  }

  function iniciar(sesion) {
    if (!Panel.tareas) {
      return;
    }
    if (iniciado) {
      semanaInicio = lunesDe(new Date());
      if (ultimoEstado) {
        render(ultimoEstado);
      }
      Panel.tareas.recargar();
      return;
    }

    mensaje = document.getElementById('resumen-mensaje');
    cuerpo = document.getElementById('resumen-cuerpo');
    etiquetaSemana = document.getElementById('resumen-semana');
    botonAnterior = document.getElementById('resumen-anterior');
    botonSiguiente = document.getElementById('resumen-siguiente');

    if (!mensaje || !cuerpo || !etiquetaSemana || !botonAnterior || !botonSiguiente) {
      return;
    }

    semanaInicio = lunesDe(new Date());

    botonAnterior.addEventListener('click', function () {
      moverSemana(-7);
    });
    botonSiguiente.addEventListener('click', function () {
      moverSemana(7);
    });

    Panel.tareas.iniciar(sesion);
    Panel.tareas.alCambiar(render);
    iniciado = true;
  }

  Panel.resumen = { iniciar: iniciar };
})(window);
