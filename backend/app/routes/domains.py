from flask import Blueprint
from app.services.domain_service import get_domain_by_slug, list_domains
from app.utils.responses import success_response

domains_bp = Blueprint("domains", __name__, url_prefix="/api/domains")


@domains_bp.get("")
def list_domains_route():
    domains = list_domains(include_inactive=False)
    return success_response({"domains": domains}, message="Domains fetched successfully")


@domains_bp.get("/<string:slug>")
def get_domain_route(slug: str):
    domain = get_domain_by_slug(slug)
    return success_response({"domain": domain.to_dict()}, message="Domain fetched successfully")
