import { Injectable, NestMiddleware } from '@nestjs/common';
import { NextFunction, Request, Response } from 'express';
import { parse } from 'querystring';

const ROUTE_INSIDE_QUERY =
  /^(\/app\/[^/?]+)\/?\?([^/]*?)\/?((?:v1\/)?(?:chat\/completions|completions|responses|embeddings|models)(?:\/[^?]*)?|(?<=\/)[^?]+)(?:\?(.*))?$/;

@Injectable()
export class BaseUrlQueryMiddleware implements NestMiddleware {
  use(req: Request, _res: Response, next: NextFunction) {
    const match = ROUTE_INSIDE_QUERY.exec(req.url);
    if (match) {
      const [, base, options, route, extra] = match;
      const query = [options, extra].filter(Boolean).join('&');
      req.url = `${base}/${route}?${query}`;
      req.query = parse(query) as Request['query'];
    }
    next();
  }
}
