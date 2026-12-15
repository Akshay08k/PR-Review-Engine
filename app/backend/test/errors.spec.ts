import { ArgumentsHost, BadRequestException, HttpStatus } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { AllExceptionsFilter } from '../src/infrastructure/errors/all-exceptions.filter';
import { AppError } from '../src/infrastructure/errors/app.error';

function createMockHost(url = '/test'): {
  host: ArgumentsHost;
  statusMock: jest.Mock;
  jsonMock: jest.Mock;
} {
  const jsonMock = jest.fn();
  const statusMock = jest.fn().mockReturnValue({ json: jsonMock });
  const host = {
    switchToHttp: () => ({
      getResponse: () => ({ status: statusMock }),
      getRequest: () => ({ url, method: 'GET' }),
    }),
  } as unknown as ArgumentsHost;

  return { host, statusMock, jsonMock };
}

describe('AllExceptionsFilter & AppError', () => {
  const mockLogger = {
    setContext: jest.fn(),
    error: jest.fn(),
    warn: jest.fn(),
  } as unknown as PinoLogger;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('formats AppError with its statusCode and code', () => {
    const filter = new AllExceptionsFilter(mockLogger);
    const { host, statusMock, jsonMock } = createMockHost('/repos');

    filter.catch(
      new AppError('Repo not found', 'REPO_NOT_FOUND', HttpStatus.NOT_FOUND),
      host,
    );

    expect(statusMock).toHaveBeenCalledWith(404);
    expect(jsonMock).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 404,
        code: 'REPO_NOT_FOUND',
        message: 'Repo not found',
        path: '/repos',
      }),
    );
  });

  it('formats Nest HttpException cleanly', () => {
    const filter = new AllExceptionsFilter(mockLogger);
    const { host, statusMock, jsonMock } = createMockHost('/health');

    filter.catch(new BadRequestException('Invalid payload'), host);

    expect(statusMock).toHaveBeenCalledWith(400);
    expect(jsonMock).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 400,
        code: 'HTTP_400',
        message: 'Invalid payload',
      }),
    );
  });

  it('masks unexpected Error details with 500 INTERNAL_ERROR', () => {
    const filter = new AllExceptionsFilter(mockLogger);
    const { host, statusMock, jsonMock } = createMockHost('/boom');

    filter.catch(new Error('secret db string'), host);

    expect(statusMock).toHaveBeenCalledWith(500);
    expect(jsonMock).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 500,
        code: 'INTERNAL_ERROR',
        message: 'An unexpected internal error occurred.',
      }),
    );
  });
});
