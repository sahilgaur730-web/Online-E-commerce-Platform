package com.shopkart.dto;

/**
 * Request DTO for updating administrative catalog curation flags on a product.
 */
public class UpdateProductFlagsRequest {

    private Boolean featured;
    private Boolean dealOfTheDay;
    private Boolean topOffer;

    public UpdateProductFlagsRequest() {
    }

    public UpdateProductFlagsRequest(Boolean featured, Boolean dealOfTheDay, Boolean topOffer) {
        this.featured = featured;
        this.dealOfTheDay = dealOfTheDay;
        this.topOffer = topOffer;
    }

    public Boolean getFeatured() {
        return featured;
    }

    public void setFeatured(Boolean featured) {
        this.featured = featured;
    }

    public Boolean getDealOfTheDay() {
        return dealOfTheDay;
    }

    public void setDealOfTheDay(Boolean dealOfTheDay) {
        this.dealOfTheDay = dealOfTheDay;
    }

    public Boolean getTopOffer() {
        return topOffer;
    }

    public void setTopOffer(Boolean topOffer) {
        this.topOffer = topOffer;
    }
}
