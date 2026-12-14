import { handleProxy } from '../../src/cloudsuite/proxy';

export default (req: Request) => handleProxy(req, process.env);

export const config = { path: '/api/cloudsuite' };
