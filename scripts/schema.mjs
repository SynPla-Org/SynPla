// Imprime el esquema de D1 tal como lo aplican las funciones. No hace falta para
// desplegar: sirve para revisarlo o para preparar una base a mano, por ejemplo:
//   npm run --silent db:schema > esquema.sql
//   npx wrangler d1 execute <base> --remote --file esquema.sql
import {schema} from '../functions/_schema.js';

process.stdout.write(schema.map((sql) => sql.trim() + ';').join('\n\n') + '\n');
